package main

import (
	"context"
	"database/sql"
	"encoding/hex"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"
)

// The history of the batteries and the fault codes, one record per drive: docs/specs/battery-history.md. The phone sums up what isn't here
// yet by the same rules (DriveHistory.kt), and adds the two. So everything is whole numbers, and sums rather than averages. Both sides run
// catalog/history-golden.json.

const (
	blocks = 8
	// Outside of these a block of seven lithium cells can't be, so the answer is something else.
	minBlockMV, maxBlockMV = 17_500, 31_500
	restDeciAmps           = 50
	workDeciAmps           = 150
	// A current gets stored when it changes, and at least once a minute.
	currentHoldsMS = 60_000
	// The load may have changed in the middle of an answer. Then the next current says so.
	currentNextMS = 3_000
	// Below it, nothing charges the 12 V battery.
	chargingMV = 13_200
	minuteMS   = 60_000
	// Only so many of the newest drives have single answers.
	detailedDrives = 40

	adapterKey = "adapter_v"
)

// historyKeys are all that a drive's record is made from.
var historyKeys = []string{
	"raw_7e2_2181", "raw_7e2_2195", "raw_7e2_2141", "hv_current_a", "hv_soc_pct", "hv_battery_c", "battery_12v", "outside_c",
	"fault_codes", "since_codes_cleared_km",
}

type point struct {
	ts   int64
	num  float64
	text string
}

// tally is a sum and what it's the sum of.
type tally [2]int64

func (t *tally) add(v int64) { t[0] += v; t[1]++ }

type blockState struct {
	N int64 `json:"n"`
	// V and Off are sums of millivolts: the blocks' own, and their distances from each answer's median.
	V   [blocks]int64 `json:"v"`
	Off [blocks]int64 `json:"off"`
	// Low is how often each was the lowest. Two that share the place both count.
	Low [blocks]int64 `json:"low"`
}

func (s *blockState) add(v [blocks]int64) {
	sorted := v
	slices.Sort(sorted[:])
	median := (sorted[blocks/2-1] + sorted[blocks/2]) / 2
	s.N++
	for i, mv := range v {
		s.V[i] += mv
		s.Off[i] += mv - median
		if mv == sorted[0] {
			s.Low[i]++
		}
	}
}

type blockHistory struct {
	All blockState `json:"all"`
	// Spread is the sum and the highest of the distances between the lowest and the highest block.
	Spread [2]int64    `json:"spread"`
	Rest   *blockState `json:"rest,omitempty"`
	Work   *blockState `json:"work,omitempty"`
	Charge *blockState `json:"charge,omitempty"`
	// Last and Answers: time, tenths of an ampere, percent, and the blocks' millivolts. Null for what nobody knows.
	Last    []*int64   `json:"last"`
	Answers [][]*int64 `json:"answers,omitempty"`
}

type volts12 struct {
	N   int64 `json:"n"`
	Sum int64 `json:"sum"`
	Min int64 `json:"min"`
	Max int64 `json:"max"`
	// Off has the readings while nothing charged the battery, Points all of them, one a minute.
	Off    [][2]int64 `json:"off,omitempty"`
	Points [][2]int64 `json:"points,omitempty"`
}

type codeRun struct {
	From  int64  `json:"from"`
	To    int64  `json:"to"`
	Codes string `json:"codes"`
}

type clearing struct {
	First [2]int64 `json:"first"`
	Last  [2]int64 `json:"last"`
	// Drops are where the km started over: the reading before, the one after, and its km.
	Drops [][3]int64 `json:"drops,omitempty"`
}

type driveHistory struct {
	ID     string        `json:"id"`
	From   int64         `json:"from"`
	To     int64         `json:"to"`
	Blocks *blockHistory `json:"blocks,omitempty"`
	// Ohm is a time and the last milliohms.
	Ohm []int64  `json:"ohm,omitempty"`
	V12 *volts12 `json:"v12,omitempty"`
	// The temperatures are in tenths of a degree: the hybrid battery's, the 12 V battery's, and outside.
	HybridC  *tally    `json:"hybridC,omitempty"`
	BatteryC *tally    `json:"batteryC,omitempty"`
	OutsideC *tally    `json:"outsideC,omitempty"`
	Codes    []codeRun `json:"codes,omitempty"`
	Cleared  *clearing `json:"cleared,omitempty"`
}

// tenths rounds the way Kotlin's side does: half goes up.
func tenths(v float64) int64 { return int64(math.Floor(v*10 + 0.5)) }
func milli(v float64) int64  { return int64(math.Floor(v*1000 + 0.5)) }

func blockVolts(text string) (v [blocks]int64, ok bool) {
	data, err := hex.DecodeString(text)
	if err != nil || len(data) < 2*blocks {
		return v, false
	}
	for i := range v {
		raw := int64(data[2*i])<<8 | int64(data[2*i+1])
		// Millivolts, from raw * 79.99 / 65535 volts.
		v[i] = (raw*79_990 + 32_767) / 65_535
		if v[i] < minBlockMV || v[i] > maxBlockMV {
			return v, false
		}
	}
	return v, true
}

// before returns the index of the last point at ts or earlier, or -1.
func before(points []point, ts int64) int {
	i, _ := slices.BinarySearchFunc(points, ts+1, func(p point, ts int64) int {
		if p.ts < ts {
			return -1
		}
		return 1
	})
	return i - 1
}

func stateOf(deciAmps int64) string {
	switch {
	case deciAmps >= workDeciAmps:
		return "work"
	case deciAmps <= -workDeciAmps:
		return "charge"
	case deciAmps >= -restDeciAmps && deciAmps <= restDeciAmps:
		return "rest"
	}
	return ""
}

// currentAt returns the current around ts, and what the battery was doing, empty if that isn't clear.
func currentAt(current []point, ts int64) (*int64, string) {
	i := before(current, ts)
	if i < 0 || ts-current[i].ts > currentHoldsMS {
		return nil, ""
	}
	amps := tenths(current[i].num)
	state := stateOf(amps)
	if i+1 < len(current) && current[i+1].ts-ts <= currentNextMS && stateOf(tenths(current[i+1].num)) != state {
		state = ""
	}
	return &amps, state
}

// reduceDrive works out a drive's record. The points of each key are in the order of time.
func reduceDrive(id string, from, to int64, samples map[string][]point) driveHistory {
	d := driveHistory{ID: id, From: from, To: to}
	minute := int64(-1)
	for _, p := range samples["raw_7e2_2181"] {
		v, ok := blockVolts(p.text)
		if !ok {
			continue
		}
		if d.Blocks == nil {
			d.Blocks = &blockHistory{}
		}
		b := d.Blocks
		amps, state := currentAt(samples["hv_current_a"], p.ts)
		b.All.add(v)
		spread := slices.Max(v[:]) - slices.Min(v[:])
		b.Spread[0] += spread
		b.Spread[1] = max(b.Spread[1], spread)
		for name, s := range map[string]**blockState{"rest": &b.Rest, "work": &b.Work, "charge": &b.Charge} {
			if name == state {
				if *s == nil {
					*s = &blockState{}
				}
				(*s).add(v)
			}
		}
		var charge *int64
		if i := before(samples["hv_soc_pct"], p.ts); i >= 0 {
			percent := int64(math.Floor(samples["hv_soc_pct"][i].num + 0.5))
			charge = &percent
		}
		b.Last = []*int64{&p.ts, amps, charge}
		for i := range v {
			b.Last = append(b.Last, &v[i])
		}
		if p.ts/minuteMS != minute {
			minute = p.ts / minuteMS
			b.Answers = append(b.Answers, b.Last)
		}
	}
	for _, p := range samples["raw_7e2_2195"] {
		data, err := hex.DecodeString(p.text)
		if err != nil || len(data) < blocks || slices.Contains(data[:blocks], 0) || slices.Contains(data[:blocks], 0xFF) {
			continue
		}
		d.Ohm = []int64{p.ts}
		for _, milliohms := range data[:blocks] {
			d.Ohm = append(d.Ohm, int64(milliohms))
		}
	}
	minute = -1
	for _, p := range samples["battery_12v"] {
		mv := milli(p.num)
		if d.V12 == nil {
			d.V12 = &volts12{Min: mv, Max: mv}
		}
		v := d.V12
		v.N++
		v.Sum += mv
		v.Min, v.Max = min(v.Min, mv), max(v.Max, mv)
		if p.ts/minuteMS != minute {
			minute = p.ts / minuteMS
			v.Points = append(v.Points, [2]int64{p.ts, mv})
			if mv < chargingMV {
				v.Off = append(v.Off, [2]int64{p.ts, mv})
			}
		}
	}
	sum := func(into **tally, v int64) {
		if *into == nil {
			*into = &tally{}
		}
		(*into).add(v)
	}
	for _, p := range samples["hv_battery_c"] {
		sum(&d.HybridC, tenths(p.num))
	}
	for _, p := range samples["outside_c"] {
		sum(&d.OutsideC, tenths(p.num))
	}
	for _, p := range samples["raw_7e2_2141"] {
		if data, err := hex.DecodeString(p.text); err == nil && len(data) >= 5 && data[4] > 0 && data[4] < 0xFF {
			sum(&d.BatteryC, (int64(data[4])-40)*10)
		}
	}
	for _, p := range samples["fault_codes"] {
		if n := len(d.Codes); n > 0 && d.Codes[n-1].Codes == p.text {
			d.Codes[n-1].To = p.ts
		} else {
			d.Codes = append(d.Codes, codeRun{From: p.ts, To: p.ts, Codes: p.text})
		}
	}
	for _, p := range samples["since_codes_cleared_km"] {
		now := [2]int64{p.ts, int64(p.num)}
		if d.Cleared == nil {
			d.Cleared = &clearing{First: now, Last: now}
		}
		if now[1] < d.Cleared.Last[1] {
			d.Cleared.Drops = append(d.Cleared.Drops, [3]int64{d.Cleared.Last[0], now[0], now[1]})
		}
		d.Cleared.Last = now
	}
	return d
}

// parseAdapter reads one of the phone's readings of the adapter's own voltmeter: "1767000000000 12600 28800000 14600", which are the time,
// the millivolts, how long ago the car last answered, and what the car itself said right after, with - for unknown.
func parseAdapter(text string) ([]*int64, bool) {
	fields := strings.Split(text, " ")
	if len(fields) != 4 {
		return nil, false
	}
	row := make([]*int64, len(fields))
	for i, field := range fields {
		if field == "-" && i >= 2 {
			continue
		}
		n, err := strconv.ParseInt(field, 10, 64)
		if err != nil || n < 0 {
			return nil, false
		}
		row[i] = &n
	}
	return row, true
}

const (
	sqlThrough = `SELECT max(seq) FROM samples WHERE device_id = (SELECT id FROM devices WHERE uuid = ?)`
	sqlDrives  = `SELECT id, uuid, first_ts, last_ts FROM trips ORDER BY first_ts, id`
	// Bounded by the drive's own time span, like the odometer's.
	sqlDriveSamples = `SELECT ts, num, text FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = ?) AND ts >= ? AND ts <= ? AND trip_id = ? ORDER BY ts, device_id, seq`
	sqlAdapter = `SELECT DISTINCT text FROM samples
		WHERE key_id = (SELECT id FROM signal_keys WHERE key = '` + adapterKey + `') AND text IS NOT NULL`
)

type history struct {
	// Through is the highest seq that's in here from the phone that asks. What it has above that, it adds itself.
	Through int64          `json:"through"`
	Drives  []driveHistory `json:"drives"`
	// Adapter has the readings of parseAdapter, oldest first.
	Adapter [][]*int64 `json:"adapter"`
}

// uploadCounts tells a driveCache which drives got more samples.
type uploadCounts struct {
	mu      sync.Mutex
	uploads map[int64]uploadCount
}

// uploadCount counts the uploads that touched a drive, from before their commit, and those that aren't through with it.
type uploadCount struct{ begun, running int64 }

// begin is called before an upload's commit, and what it returns after it.
func (c *uploadCounts) begin(trips map[string]*tripSpan) (end func()) {
	c.count(trips, uploadCount{1, 1})
	return func() { c.count(trips, uploadCount{0, -1}) }
}

func (c *uploadCounts) count(trips map[string]*tripSpan, by uploadCount) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.uploads == nil {
		c.uploads = map[int64]uploadCount{}
	}
	for _, t := range trips {
		n := c.uploads[t.id]
		c.uploads[t.id] = uploadCount{n.begun + by.begun, n.running + by.running}
	}
}

func (c *uploadCounts) counts() map[int64]uploadCount {
	c.mu.Lock()
	defer c.mu.Unlock()
	return maps.Clone(c.uploads)
}

// driveCache keeps each drive's record of one kind until an upload adds to that drive. Nothing of it is ever stored, so a better way of
// counting applies to every drive there ever was, and no migration can hurt one.
type driveCache[T any] struct {
	// One request at a time, so a record is never newer than the request's own view of the database.
	building sync.Mutex
	// drives is only for whoever holds building.
	drives map[int64]cachedDrive[T]
	// onSnapshot is for tests: it runs once a request has its view of the database.
	onSnapshot func()
}

type cachedDrive[T any] struct {
	begun  int64
	record T
}

// driveRecords returns a record of every drive, the oldest first, made by reduce from the samples of keys. In the same view of the database, first
// runs before that and last after it.
func driveRecords[T any](ctx context.Context, s *store, cache *driveCache[T], keys []string,
	reduce func(id string, from, to int64, samples map[string][]point) T, first, last func(*sql.Tx) error) ([]T, error) {
	cache.building.Lock()
	defer cache.building.Unlock()
	records := []T{}
	// What a record made from this request's view surely has: every upload that ended before the view, so counted before it. A record
	// is kept under that count only, and never while an upload was running.
	before := s.uploads.counts()
	err := s.readTx(ctx, func(tx *sql.Tx) error {
		// The first query is what takes the view.
		if err := first(tx); err != nil {
			return err
		}
		if cache.onSnapshot != nil {
			cache.onSnapshot()
		}
		// What this view may have: every upload that began before it, so counted after it. An old record has to match that.
		after := s.uploads.counts()
		trips, err := queryAll(ctx, tx, sqlDrives, func(rows *sql.Rows) (t struct {
			id, from, to int64
			uuid         string
		}, err error) {
			return t, rows.Scan(&t.id, &t.uuid, &t.from, &t.to)
		})
		if err != nil {
			return err
		}
		for _, t := range trips {
			cached, ok := cache.drives[t.id]
			record := cached.record
			if !ok || cached.begun != after[t.id].begun {
				samples := map[string][]point{}
				for _, key := range keys {
					samples[key], err = queryAll(ctx, tx, sqlDriveSamples, func(rows *sql.Rows) (p point, err error) {
						var num sql.NullFloat64
						var text sql.NullString
						err = rows.Scan(&p.ts, &num, &text)
						p.num, p.text = num.Float64, text.String
						return p, err
					}, key, t.from, t.to, t.id)
					if err != nil {
						return err
					}
				}
				record = reduce(t.uuid, t.from, t.to, samples)
				delete(cache.drives, t.id)
				if n := before[t.id]; n.running == 0 {
					if cache.drives == nil {
						cache.drives = map[int64]cachedDrive[T]{}
					}
					cache.drives[t.id] = cachedDrive[T]{n.begun, record}
				}
			}
			records = append(records, record)
		}
		return last(tx)
	})
	return records, err
}

func (s *store) driveHistory(ctx context.Context, device string) (history, error) {
	h := history{Adapter: [][]*int64{}}
	drives, err := driveRecords(ctx, s, &s.history, historyKeys, reduceDrive, func(tx *sql.Tx) error {
		var through sql.NullInt64
		err := tx.QueryRowContext(ctx, sqlThrough, device).Scan(&through)
		h.Through = through.Int64
		return err
	}, func(tx *sql.Tx) error {
		texts, err := queryAll(ctx, tx, sqlAdapter, func(rows *sql.Rows) (text string, err error) { return text, rows.Scan(&text) })
		for _, text := range texts {
			if row, ok := parseAdapter(text); ok {
				h.Adapter = append(h.Adapter, row)
			}
		}
		slices.SortFunc(h.Adapter, func(a, b []*int64) int { return int(*a[0] - *b[0]) })
		return err
	})
	for i := range drives {
		if i < len(drives)-detailedDrives {
			drives[i] = drives[i].withoutDetails()
		}
	}
	h.Drives = drives
	return h, err
}

func (d driveHistory) withoutDetails() driveHistory {
	if d.Blocks != nil {
		b := *d.Blocks
		b.Answers = nil
		d.Blocks = &b
	}
	if d.V12 != nil {
		v := *d.V12
		v.Points = nil
		d.V12 = &v
	}
	return d
}

func queryAll[T any](ctx context.Context, tx *sql.Tx, query string, scan func(*sql.Rows) (T, error), args ...any) ([]T, error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var all []T
	for rows.Next() {
		one, err := scan(rows)
		if err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, rows.Err()
}
