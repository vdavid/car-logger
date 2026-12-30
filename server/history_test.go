package main

import (
	"compress/gzip"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
)

type golden struct {
	Samples []struct {
		TS   int64    `json:"ts"`
		Key  string   `json:"key"`
		Num  *float64 `json:"num"`
		Text *string  `json:"text"`
	} `json:"samples"`
	Drive json.RawMessage `json:"drive"`
}

func loadGolden(t *testing.T) (samples []sample, want any) {
	t.Helper()
	data, err := os.ReadFile("../catalog/history-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g golden
	if err := json.Unmarshal(data, &g); err != nil {
		t.Fatal(err)
	}
	for i, s := range g.Samples {
		samples = append(samples, sample{Seq: int64(i + 1), TS: s.TS, Trip: trip1, Key: s.Key, Num: s.Num, Text: s.Text})
	}
	if err := json.Unmarshal(g.Drive, &want); err != nil {
		t.Fatal(err)
	}
	return samples, want
}

type anyHistory struct {
	Through int64
	Drives  []any
	Adapter [][]*int64
}

const historyOfA = "/v1/history?device=" + deviceA

// However the samples arrive, and whatever was asked in between, the record is the same as the phone's.
func TestHistoryMatchesThePhones(t *testing.T) {
	samples, want := loadGolden(t)
	ts := newTestServer(t)
	if h := get[anyHistory](ts, historyOfA); h.Through != 0 || h.Drives == nil || len(h.Drives) != 0 {
		t.Errorf("an empty database has %+v", h)
	}
	// The newest first, so the beginning of the drive moves too.
	half := len(samples) / 2
	ts.mustPost(deviceA, samples[half:]...)
	if h := get[anyHistory](ts, historyOfA); len(h.Drives) != 1 {
		t.Fatalf("%+v", h)
	}
	ts.mustPost(deviceA, samples[:half]...)
	h := get[anyHistory](ts, historyOfA)
	same(t, h.Drives, []any{want})
	if h.Through != int64(len(samples)) {
		t.Errorf("through %d", h.Through)
	}
	// Asked again, it comes from the cache, and an upload of nothing new changes nothing.
	ts.mustPost(deviceA, samples...)
	same(t, get[anyHistory](ts, historyOfA).Drives, []any{want})
	if h := get[anyHistory](ts, "/v1/history?device="+deviceB); h.Through != 0 || len(h.Drives) != 1 {
		t.Errorf("another phone sees %+v", h)
	}
}

func TestHistoryKeepsOnlyTheNewestDrivesInDetail(t *testing.T) {
	ts := newTestServer(t)
	var samples []sample
	for i := range int64(detailedDrives + 2) {
		at := baseTS + i*3_600_000
		drive := []sample{num(3*i+1, at, "battery_12v", 14.6), num(3*i+2, at+1000, "battery_12v", 12.1),
			text(3*i+3, at+60_000, "raw_7e2_2181", strings.Repeat("5280", 8))}
		for _, s := range drive {
			s.Trip = fmt.Sprintf("%08x-0000-4000-8000-000000000001", i)
			samples = append(samples, s)
		}
	}
	ts.mustPost(deviceA, samples...)
	// Twice: leaving something out must not touch what's kept.
	for range 2 {
		h, err := ts.store.driveHistory(t.Context(), deviceA)
		if err != nil || len(h.Drives) != detailedDrives+2 {
			t.Fatal(len(h.Drives), err)
		}
		for i, d := range h.Drives {
			if detailed := i >= 2; (d.V12.Points != nil) != detailed || (d.Blocks.Answers != nil) != detailed || d.Blocks.Last == nil {
				t.Errorf("drive %d: %+v %+v", i, d.V12, d.Blocks)
			}
		}
	}
}

func TestHistoryHasTheAdaptersReadings(t *testing.T) {
	ts := newTestServer(t)
	ts.mustPost(deviceA,
		text(1, baseTS, "adapter_v", "2000 12600 28800000 -"), text(2, baseTS+1, "adapter_v", "1000 14700 - 14600"),
		text(3, baseTS+2, "adapter_v", "1000 14700 - 14600"), text(4, baseTS+3, "adapter_v", "nonsense"),
		text(5, baseTS+4, "adapter_v", "- 1 2 3"), text(6, baseTS+5, "adapter_v", "1 -5 2 3"))
	same(t, get[anyHistory](ts, historyOfA).Adapter, []any{[]any{1000, 14700, nil, 14600}, []any{2000, 12600, 28800000, nil}})
}

func TestHistoryIsZippedOnRequest(t *testing.T) {
	samples, _ := loadGolden(t)
	ts := newTestServer(t)
	ts.mustPost(deviceA, samples...)
	w := ts.do("GET", historyOfA, testConfig.readToken, nil, "Accept-Encoding", "gzip")
	if w.Code != http.StatusOK || w.Header().Get("Content-Encoding") != "gzip" {
		t.Fatal(w.Code, w.Header())
	}
	zr, err := gzip.NewReader(w.Body)
	if err != nil {
		t.Fatal(err)
	}
	var h anyHistory
	if err := json.NewDecoder(zr).Decode(&h); err != nil {
		t.Fatal(err)
	}
	same(t, h, get[anyHistory](ts, historyOfA))
	for _, target := range []string{"/v1/history", "/v1/history?device=me", "/v1/history?device=" + deviceA + "&key=rpm"} {
		if w := ts.do("GET", target, testConfig.readToken, nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s = %d", target, w.Code)
		}
	}
}

func TestBefore(t *testing.T) {
	points := []point{{ts: 10}, {ts: 20}, {ts: 20}, {ts: 30}}
	got := []int{}
	for _, ts := range []int64{9, 10, 19, 20, 29, 30, 99} {
		got = append(got, before(points, ts))
	}
	if !slices.Equal(got, []int{-1, 0, 0, 2, 2, 3, 3}) {
		t.Error(got)
	}
}

// An upload that commits right after a request took its view of the database must still be in the next answer.
func TestHistoryNeverKeepsWhatAnUploadChangedMeanwhile(t *testing.T) {
	ts := newTestServer(t)
	ts.mustPost(deviceA, num(1, baseTS, "battery_12v", 14.6))
	ts.store.history.onSnapshot = func() {
		ts.store.history.onSnapshot = nil
		ts.mustPost(deviceA, num(2, baseTS+1000, "battery_12v", 14.5))
	}
	for i, want := range []int64{1, 2, 2} {
		h, err := ts.store.driveHistory(t.Context(), deviceA)
		if err != nil {
			t.Fatal(err)
		}
		if h.Through != want || h.Drives[0].V12.N != want {
			t.Errorf("request %d: through %d with %d readings, want %d of both", i, h.Through, h.Drives[0].V12.N, want)
		}
	}
}

// Whatever the timing, what an answer says it has is in it.
func TestHistoryUnderUploads(t *testing.T) {
	ts := newTestServer(t)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := range int64(400) {
			if _, err := ts.store.ingest(t.Context(), deviceA, []sample{num(i+1, baseTS+i, "battery_12v", 14.6)}); err != nil {
				t.Error(err)
				return
			}
		}
	}()
	for running := true; running; {
		select {
		case <-done:
			running = false
		default:
		}
		h, err := ts.store.driveHistory(t.Context(), deviceA)
		if err != nil {
			t.Fatal(err)
		}
		if h.Through > 0 && h.Drives[0].V12.N != h.Through {
			t.Fatalf("through %d with %d readings", h.Through, h.Drives[0].V12.N)
		}
	}
}
