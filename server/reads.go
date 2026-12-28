package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"time"
	_ "time/tzdata" // The container has no zoneinfo files.
)

const odometerKey = "odometer_km"

var stockholm = func() *time.Location {
	loc, err := time.LoadLocation("Europe/Stockholm")
	if err != nil {
		panic(err)
	}
	return loc
}()

// The read queries are constants so a test can check the plan of each.
const (
	sqlLatestPerKey = `SELECT k.key, s.num, s.text, s.ts FROM signal_keys k
		JOIN samples s ON (s.device_id, s.seq) = (
			SELECT device_id, seq FROM samples WHERE key_id = k.id ORDER BY ts DESC, device_id DESC, seq DESC LIMIT 1)`
	sqlLastSeen = `SELECT max(ts) FROM samples`

	// Exactly odometer_km: the readings the phone distrusts are under odometer_km_rejected.
	sqlFirstOdometer = `SELECT num, ts FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = '` + odometerKey + `') AND ts >= ? AND ts <= ? AND num IS NOT NULL
		ORDER BY ts, device_id, seq LIMIT 1`
	sqlLastOdometer = `SELECT num, ts FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = '` + odometerKey + `') AND ts >= ? AND ts <= ? AND num IS NOT NULL
		ORDER BY ts DESC, device_id DESC, seq DESC LIMIT 1`

	sqlTrips = `SELECT id, uuid, first_ts, last_ts FROM trips WHERE first_ts <= ? AND last_ts >= ? ORDER BY first_ts, id`
	// Bounded by the trip's own time span, so it reads that stretch of the odometer's index only.
	sqlTripFirstOdometer = `SELECT num, ts FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = '` + odometerKey + `') AND ts >= ? AND ts <= ? AND num IS NOT NULL
		AND trip_id = ? ORDER BY ts, device_id, seq LIMIT 1`
	sqlTripLastOdometer = `SELECT num, ts FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = '` + odometerKey + `') AND ts >= ? AND ts <= ? AND num IS NOT NULL
		AND trip_id = ? ORDER BY ts DESC, device_id DESC, seq DESC LIMIT 1`

	sqlPageColumns = `SELECT s.device_id, d.uuid, s.seq, s.ts, t.uuid, k.key, s.num, s.text
		FROM samples s JOIN devices d ON d.id = s.device_id JOIN trips t ON t.id = s.trip_id JOIN signal_keys k ON k.id = s.key_id`
	sqlPageOrder = ` AND (s.ts, s.device_id, s.seq) > (?, ?, ?) AND s.ts <= ? ORDER BY s.ts, s.device_id, s.seq LIMIT ?`
	sqlPageAll   = sqlPageColumns + ` WHERE true` + sqlPageOrder
	sqlPageByKey = sqlPageColumns + ` WHERE s.key_id = (SELECT id FROM signal_keys WHERE key = ?)` + sqlPageOrder
)

// timeRange is inclusive at both ends, in Unix milliseconds.
type timeRange struct{ from, to int64 }

var allTime = timeRange{from: 0, to: math.MaxInt64}

type signalValue struct {
	Num  *float64 `json:"num,omitempty"`
	Text *string  `json:"text,omitempty"`
	TS   int64    `json:"ts"`
}

type state struct {
	Signals  map[string]signalValue `json:"signals"`
	LastSeen *int64                 `json:"last_seen"`
}

type odometerReading struct {
	KM float64 `json:"km"`
	TS int64   `json:"ts"`
}

type odometerDay struct {
	Date  string          `json:"date"`
	First odometerReading `json:"first"`
	Last  odometerReading `json:"last"`
}

type trip struct {
	ID            string           `json:"id"`
	Start         int64            `json:"start"`
	End           int64            `json:"end"`
	FirstOdometer *odometerReading `json:"first_odometer"`
	LastOdometer  *odometerReading `json:"last_odometer"`
}

type storedSample struct {
	Device string `json:"device"`
	sample
}

// cursor is the position of the last row of a page, in the pages' order.
type cursor struct{ ts, deviceID, seq int64 }

func (c cursor) String() string { return fmt.Sprintf("%d-%d-%d", c.ts, c.deviceID, c.seq) }

func parseCursor(s string) (cursor, error) {
	var c cursor
	if _, err := fmt.Sscanf(s, "%d-%d-%d", &c.ts, &c.deviceID, &c.seq); err != nil || c.String() != s || c.ts < 0 {
		return cursor{}, errors.New("not a cursor from an earlier page's \"next\"")
	}
	return c, nil
}

// readTx gives a read that takes several queries one consistent view.
func (s *store) readTx(ctx context.Context, f func(*sql.Tx) error) error {
	tx, err := s.read.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	return f(tx)
}

func (s *store) state(ctx context.Context) (state, error) {
	st := state{Signals: map[string]signalValue{}}
	err := s.readTx(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, sqlLastSeen).Scan(&st.LastSeen); err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx, sqlLatestPerKey)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var key string
			var v signalValue
			if err := rows.Scan(&key, &v.Num, &v.Text, &v.TS); err != nil {
				return err
			}
			st.Signals[key] = v
		}
		return rows.Err()
	})
	return st, err
}

type querier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// queryOdometer returns nil when no reading matches.
func queryOdometer(ctx context.Context, q querier, query string, args ...any) (*odometerReading, error) {
	var r odometerReading
	err := q.QueryRowContext(ctx, query, args...).Scan(&r.KM, &r.TS)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

func (s *store) latestOdometer(ctx context.Context) (*odometerReading, error) {
	return queryOdometer(ctx, s.read, sqlLastOdometer, allTime.from, allTime.to)
}

// odometerDays hops from one day with readings to the next, with two index lookups per day.
func (s *store) odometerDays(ctx context.Context, r timeRange) ([]odometerDay, error) {
	days := []odometerDay{}
	err := s.readTx(ctx, func(tx *sql.Tx) error {
		for from := r.from; from <= r.to; {
			first, err := queryOdometer(ctx, tx, sqlFirstOdometer, from, r.to)
			if err != nil {
				return err
			}
			if first == nil {
				return nil
			}
			date := time.UnixMilli(first.TS).In(stockholm)
			end := endOfDay(date)
			last, err := queryOdometer(ctx, tx, sqlLastOdometer, first.TS, min(end, r.to))
			if err != nil {
				return err
			}
			days = append(days, odometerDay{Date: date.Format(time.DateOnly), First: *first, Last: *last})
			from = end + 1
		}
		return nil
	})
	return days, err
}

// endOfDay is the last millisecond of t's Stockholm day, which is 23 or 25 hours long at the DST changes.
func endOfDay(t time.Time) int64 {
	y, m, d := t.Date()
	return time.Date(y, m, d+1, 0, 0, 0, 0, stockholm).UnixMilli() - 1
}

// trips returns every trip that overlaps the range, by start.
func (s *store) trips(ctx context.Context, r timeRange) ([]trip, error) {
	trips := []trip{}
	err := s.readTx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, sqlTrips, r.to, r.from)
		if err != nil {
			return err
		}
		defer rows.Close()
		var ids []int64
		for rows.Next() {
			var id int64
			var t trip
			if err := rows.Scan(&id, &t.ID, &t.Start, &t.End); err != nil {
				return err
			}
			ids = append(ids, id)
			trips = append(trips, t)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range trips {
			t := &trips[i]
			if t.FirstOdometer, err = queryOdometer(ctx, tx, sqlTripFirstOdometer, t.Start, t.End, ids[i]); err != nil {
				return err
			}
			if t.LastOdometer, err = queryOdometer(ctx, tx, sqlTripLastOdometer, t.Start, t.End, ids[i]); err != nil {
				return err
			}
		}
		return nil
	})
	return trips, err
}

// samplePage returns up to limit samples, oldest first, and the cursor of the next page (nil on the last one).
// An empty key means every key.
func (s *store) samplePage(ctx context.Context, key string, r timeRange, after *cursor, limit int) ([]storedSample, *cursor, error) {
	// Device ids start at 1, so this start includes every row at r.from.
	start := cursor{ts: r.from}
	if after != nil && after.ts >= r.from {
		start = *after
	}
	query, args := sqlPageAll, []any{}
	if key != "" {
		query, args = sqlPageByKey, []any{key}
	}
	args = append(args, start.ts, start.deviceID, start.seq, r.to, limit+1)
	rows, err := s.read.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	page := []storedSample{}
	var last cursor
	for rows.Next() {
		if len(page) == limit {
			return page, &last, nil
		}
		var smp storedSample
		if err := rows.Scan(&last.deviceID, &smp.Device, &smp.Seq, &smp.TS, &smp.Trip, &smp.Key, &smp.Num, &smp.Text); err != nil {
			return nil, nil, err
		}
		last.seq, last.ts = smp.Seq, smp.TS
		page = append(page, smp)
	}
	return page, nil, rows.Err()
}
