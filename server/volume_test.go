package main

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestVolume times uploads and reads on two million samples, about half a year. Run it with
// CAR_VOLUME_TEST=1 go test -run TestVolume -v .
func TestVolume(t *testing.T) {
	if os.Getenv("CAR_VOLUME_TEST") == "" {
		t.Skip("CAR_VOLUME_TEST is not set")
	}
	path := filepath.Join(t.TempDir(), "car.db")
	s, err := openStore(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	keys := []string{"speed_kmh", "rpm", "coolant_c", odometerKey, "hv_soc_pct", "hv_current_a", "raw_7e2_2181"}
	seq, ts := int64(0), int64(1767222000000)
	middle := ts
	answer := strings.Repeat("5280", 8) + "AE0008"
	var worst time.Duration
	for b := range 400 {
		trip := fmt.Sprintf("%08x-0000-4000-8000-000000000001", b)
		batch := make([]sample, maxBatch)
		for i := range batch {
			seq++
			ts += 700
			v := float64(seq) / 3
			batch[i] = sample{Seq: seq, TS: ts, Trip: trip, Key: keys[i%len(keys)], Num: &v}
			if batch[i].Key == "raw_7e2_2181" {
				batch[i].Num, batch[i].Text = nil, &answer
			}
		}
		start := time.Now()
		if res, err := s.ingest(t.Context(), deviceA, batch); err != nil || res.AckedThrough != seq {
			t.Fatal(res, err)
		}
		worst = max(worst, time.Since(start))
		ts += (11 * time.Hour).Milliseconds()
		if b == 200 {
			middle = ts
		}
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("slowest batch %v, database %d MB", worst, info.Size()>>20)

	timed := func(name string, f func() (int, error)) {
		start := time.Now()
		n, err := f()
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%s: %d rows in %v", name, n, time.Since(start))
	}
	fromMiddle := timeRange{middle, math.MaxInt64}
	timed("state", func() (int, error) { r, err := s.state(t.Context()); return len(r.Signals), err })
	timed("odometer", func() (int, error) { _, err := s.latestOdometer(t.Context()); return 1, err })
	timed("odometer days", func() (int, error) { r, err := s.odometerDays(t.Context(), allTime); return len(r), err })
	timed("trips", func() (int, error) { r, err := s.trips(t.Context(), allTime); return len(r), err })
	timed("page of one key", func() (int, error) {
		r, _, err := s.samplePage(t.Context(), "rpm", fromMiddle, nil, maxPageSize)
		return len(r), err
	})
	timed("page of all keys", func() (int, error) {
		r, _, err := s.samplePage(t.Context(), "", fromMiddle, nil, maxPageSize)
		return len(r), err
	})
	for _, name := range []string{"history", "history again"} {
		timed(name, func() (int, error) { h, err := s.driveHistory(t.Context(), deviceA); return len(h.Drives), err })
	}
	for _, name := range []string{"health", "health again"} {
		timed(name, func() (int, error) { d, err := s.driveHealth(t.Context()); return len(d), err })
	}
	timed("backup", func() (int, error) { return 1, backup(t.Context(), path, path+".backup") })
}
