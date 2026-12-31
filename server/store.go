package main

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"path/filepath"

	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// sample is one reading, in the shape the phone sends it.
type sample struct {
	Seq  int64    `json:"seq"`
	TS   int64    `json:"ts"`
	Trip string   `json:"trip"`
	Key  string   `json:"key"`
	Num  *float64 `json:"num,omitempty"`
	Text *string  `json:"text,omitempty"`
}

type ingestResult struct {
	AckedThrough int64 `json:"acked_through"`
	Stored       int   `json:"stored"`
	Duplicates   int   `json:"duplicates"`
}

// conflictError means a (device, seq) arrived again with different content.
type conflictError struct{ seq int64 }

func (e *conflictError) Error() string {
	return fmt.Sprintf("seq %d is already stored with different content", e.seq)
}

// store holds one connection for writes and a pool that can only read, so a long read never
// makes an upload wait (WAL) and two uploads never race.
type store struct {
	write *sql.DB
	read  *sql.DB

	uploads uploadCounts
	history driveCache[driveHistory]
	health  driveCache[healthDrive]
}

func dsn(path string, params url.Values) string {
	u := url.URL{Scheme: "file", Opaque: (&url.URL{Path: path}).EscapedPath(), RawQuery: params.Encode()}
	return u.String()
}

func openStore(ctx context.Context, path string) (*store, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	common := []string{"busy_timeout(10000)", "foreign_keys(1)"}
	write, err := sql.Open("sqlite", dsn(path, url.Values{
		"_txlock": {"immediate"},
		"_pragma": append([]string{"journal_mode(WAL)", "synchronous(FULL)"}, common...),
	}))
	if err != nil {
		return nil, err
	}
	write.SetMaxOpenConns(1)
	s := &store{write: write}
	if err := s.checkDurability(ctx); err != nil {
		return nil, errors.Join(err, s.close())
	}
	if err := migrate(ctx, write); err != nil {
		return nil, errors.Join(err, s.close())
	}
	s.read, err = sql.Open("sqlite", dsn(path, url.Values{
		"_pragma": append([]string{"query_only(1)"}, common...),
	}))
	if err != nil {
		return nil, errors.Join(err, s.close())
	}
	s.read.SetMaxOpenConns(4)
	return s, nil
}

// checkDurability reads the settings back, because SQLite keeps the old journal mode without an
// error when it can't switch (on some network filesystems, for one).
func (s *store) checkDurability(ctx context.Context) error {
	var journal string
	var synchronous int
	if err := s.write.QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&journal); err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	if err := s.write.QueryRowContext(ctx, "PRAGMA synchronous").Scan(&synchronous); err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	if journal != "wal" || synchronous != 2 {
		return fmt.Errorf("database runs with journal_mode=%s synchronous=%d, want wal and 2 (FULL)", journal, synchronous)
	}
	return nil
}

func (s *store) close() error {
	var err error
	if s.read != nil {
		err = s.read.Close()
	}
	// Last, so closing it checkpoints the WAL into the database file.
	return errors.Join(err, s.write.Close())
}

func (s *store) ping(ctx context.Context) error {
	var n int
	return s.read.QueryRowContext(ctx, "SELECT count(*) FROM devices").Scan(&n)
}

// migrate applies the files in migrations/ in name order. PRAGMA user_version counts the applied ones.
func migrate(ctx context.Context, db *sql.DB) error {
	names, err := fs.Glob(migrationFiles, "migrations/*.sql")
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > len(names) {
		return fmt.Errorf("database is at migration %d, this binary only knows %d: run a newer one", version, len(names))
	}
	for i := version; i < len(names); i++ {
		script, err := migrationFiles.ReadFile(names[i])
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, string(script)); err != nil {
			return fmt.Errorf("%s: %w", names[i], err)
		}
		if _, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", i+1)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ingest stores a batch in one transaction and returns only after it's committed.
func (s *store) ingest(ctx context.Context, device string, samples []sample) (ingestResult, error) {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return ingestResult{}, err
	}
	defer tx.Rollback()

	var deviceID, acked int64
	if _, err := tx.ExecContext(ctx, "INSERT INTO devices (uuid) VALUES (?) ON CONFLICT DO NOTHING", device); err != nil {
		return ingestResult{}, err
	}
	err = tx.QueryRowContext(ctx, "SELECT id, acked_through FROM devices WHERE uuid = ?", device).Scan(&deviceID, &acked)
	if err != nil {
		return ingestResult{}, err
	}

	b := batchWriter{tx: tx, deviceID: deviceID, keys: map[string]int64{}, trips: map[string]*tripSpan{}}
	if err := b.prepare(ctx); err != nil {
		return ingestResult{}, err
	}
	var res ingestResult
	for _, smp := range samples {
		isNew, err := b.add(ctx, smp)
		if err != nil {
			return ingestResult{}, err
		}
		if isNew {
			res.Stored++
		} else {
			res.Duplicates++
		}
	}
	if err := b.saveTripSpans(ctx); err != nil {
		return ingestResult{}, err
	}

	res.AckedThrough, err = contiguousThrough(ctx, tx, deviceID, acked)
	if err != nil {
		return ingestResult{}, err
	}
	if res.AckedThrough != acked {
		_, err = tx.ExecContext(ctx, "UPDATE devices SET acked_through = ? WHERE id = ?", res.AckedThrough, deviceID)
		if err != nil {
			return ingestResult{}, err
		}
	}
	defer s.uploads.begin(b.trips)()
	if err := tx.Commit(); err != nil {
		return ingestResult{}, err
	}
	return res, nil
}

// contiguousThrough walks up from acked to the last seq before the first gap.
func contiguousThrough(ctx context.Context, tx *sql.Tx, deviceID, acked int64) (int64, error) {
	rows, err := tx.QueryContext(ctx, "SELECT seq FROM samples WHERE device_id = ? AND seq > ? ORDER BY seq", deviceID, acked)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	for rows.Next() {
		var seq int64
		if err := rows.Scan(&seq); err != nil {
			return 0, err
		}
		if seq != acked+1 {
			break
		}
		acked = seq
	}
	return acked, rows.Err()
}

type tripSpan struct {
	id          int64
	first, last int64
}

type batchWriter struct {
	tx       *sql.Tx
	deviceID int64
	insert   *sql.Stmt
	keys     map[string]int64
	trips    map[string]*tripSpan
}

func (b *batchWriter) prepare(ctx context.Context) (err error) {
	// The transaction closes its statements.
	b.insert, err = b.tx.PrepareContext(ctx, `INSERT INTO samples (device_id, seq, ts, trip_id, key_id, num, text)
		VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (device_id, seq) DO NOTHING`)
	return err
}

// add stores one sample. It returns false for an exact duplicate and a conflictError for a different one.
func (b *batchWriter) add(ctx context.Context, smp sample) (bool, error) {
	keyID, err := b.keyID(ctx, smp.Key)
	if err != nil {
		return false, err
	}
	trip, err := b.trip(ctx, smp.Trip, smp.TS)
	if err != nil {
		return false, err
	}
	r, err := b.insert.ExecContext(ctx, b.deviceID, smp.Seq, smp.TS, trip.id, keyID, smp.Num, smp.Text)
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return false, err
	}
	if n == 1 {
		trip.first = min(trip.first, smp.TS)
		trip.last = max(trip.last, smp.TS)
		return true, nil
	}
	var same bool
	err = b.tx.QueryRowContext(ctx, `SELECT ts = ? AND trip_id = ? AND key_id = ? AND num IS ? AND text IS ?
		FROM samples WHERE device_id = ? AND seq = ?`,
		smp.TS, trip.id, keyID, smp.Num, smp.Text, b.deviceID, smp.Seq).Scan(&same)
	if err != nil {
		return false, err
	}
	if !same {
		return false, &conflictError{seq: smp.Seq}
	}
	return false, nil
}

func (b *batchWriter) keyID(ctx context.Context, key string) (int64, error) {
	if id, ok := b.keys[key]; ok {
		return id, nil
	}
	if _, err := b.tx.ExecContext(ctx, "INSERT INTO signal_keys (key) VALUES (?) ON CONFLICT DO NOTHING", key); err != nil {
		return 0, err
	}
	var id int64
	if err := b.tx.QueryRowContext(ctx, "SELECT id FROM signal_keys WHERE key = ?", key).Scan(&id); err != nil {
		return 0, err
	}
	b.keys[key] = id
	return id, nil
}

func (b *batchWriter) trip(ctx context.Context, uuid string, ts int64) (*tripSpan, error) {
	if t, ok := b.trips[uuid]; ok {
		return t, nil
	}
	_, err := b.tx.ExecContext(ctx, `INSERT INTO trips (device_id, uuid, first_ts, last_ts) VALUES (?, ?, ?, ?)
		ON CONFLICT DO NOTHING`, b.deviceID, uuid, ts, ts)
	if err != nil {
		return nil, err
	}
	t := &tripSpan{}
	err = b.tx.QueryRowContext(ctx, "SELECT id, first_ts, last_ts FROM trips WHERE device_id = ? AND uuid = ?", b.deviceID, uuid).
		Scan(&t.id, &t.first, &t.last)
	if err != nil {
		return nil, err
	}
	b.trips[uuid] = t
	return t, nil
}

func (b *batchWriter) saveTripSpans(ctx context.Context) error {
	for _, t := range b.trips {
		_, err := b.tx.ExecContext(ctx, `UPDATE trips SET first_ts = ?1, last_ts = ?2
			WHERE id = ?3 AND (first_ts, last_ts) <> (?1, ?2)`, t.first, t.last, t.id)
		if err != nil {
			return err
		}
	}
	return nil
}
