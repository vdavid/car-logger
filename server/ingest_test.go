package main

import (
	"bytes"
	"math"
	"net/http"
	"strings"
	"sync"
	"testing"
)

func TestAckedThrough(t *testing.T) {
	type step struct {
		seqs []int64
		want ingestResult
	}
	for name, steps := range map[string][]step{
		"in order":           {{[]int64{1, 2, 3}, ingestResult{3, 3, 0}}, {[]int64{4, 5}, ingestResult{5, 2, 0}}},
		"empty batch":        {{nil, ingestResult{0, 0, 0}}, {[]int64{1}, ingestResult{1, 1, 0}}, {nil, ingestResult{1, 0, 0}}},
		"unsorted batch":     {{[]int64{3, 1, 2}, ingestResult{3, 3, 0}}},
		"gap inside a batch": {{[]int64{1, 2, 4, 5}, ingestResult{2, 4, 0}}, {[]int64{3}, ingestResult{5, 1, 0}}},
		"starts with a gap":  {{[]int64{2, 3}, ingestResult{0, 2, 0}}, {[]int64{1}, ingestResult{3, 1, 0}}},
		"batches out of order": {
			{[]int64{7, 8, 9}, ingestResult{0, 3, 0}},
			{[]int64{4, 5}, ingestResult{0, 2, 0}},
			{[]int64{1, 2, 3}, ingestResult{5, 3, 0}},
			{[]int64{6}, ingestResult{9, 1, 0}},
		},
		"duplicates": {
			{[]int64{1, 2}, ingestResult{2, 2, 0}},
			{[]int64{1, 2}, ingestResult{2, 0, 2}},
			{[]int64{2, 3, 3}, ingestResult{3, 1, 2}},
			{[]int64{5, 5}, ingestResult{3, 1, 1}},
			{[]int64{4, 5}, ingestResult{5, 1, 1}},
		},
	} {
		t.Run(name, func(t *testing.T) {
			ts := newTestServer(t)
			for _, s := range steps {
				same(t, ts.mustPost(deviceA, speeds(s.seqs...)...), s.want)
			}
		})
	}
}

func TestDevicesCountSeparately(t *testing.T) {
	ts := newTestServer(t)
	same(t, ts.mustPost(deviceA, speeds(1, 2, 3)...), ingestResult{3, 3, 0})
	same(t, ts.mustPost(deviceB, speeds(1, 3)...), ingestResult{1, 2, 0})
	same(t, ts.mustPost(strings.ToUpper(deviceA), speeds(3, 4)...), ingestResult{4, 1, 1})
}

func TestConflictRollsBackTheWholeBatch(t *testing.T) {
	stored := num(2, baseTS, "speed_kmh", 50)
	otherTrip := stored
	otherTrip.Trip = trip2
	for name, changed := range map[string]sample{
		"num":         num(2, baseTS, "speed_kmh", 50.5),
		"ts":          num(2, baseTS+1, "speed_kmh", 50),
		"key":         num(2, baseTS, "rpm", 50),
		"num to text": text(2, baseTS, "speed_kmh", "50"),
		"trip":        otherTrip,
	} {
		t.Run(name, func(t *testing.T) {
			ts := newTestServer(t)
			ts.mustPost(deviceA, speeds(1)...)
			ts.mustPost(deviceA, stored)
			w := ts.post(deviceA, append(speeds(3, 4), changed)...)
			if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), `"seq":2`) {
				t.Fatalf("got %d %s", w.Code, w.Body)
			}
			if n := ts.count(); n != 2 {
				t.Errorf("%d samples stored, want 2", n)
			}
			// The original is intact, and the ack doesn't count what was rolled back.
			same(t, ts.mustPost(deviceA, stored), ingestResult{2, 0, 1})
		})
	}
}

func TestConflictWithinABatch(t *testing.T) {
	ts := newTestServer(t)
	w := ts.post(deviceA, num(1, baseTS, "rpm", 1), num(1, baseTS, "rpm", 2))
	if w.Code != http.StatusConflict || ts.count() != 0 {
		t.Fatalf("got %d with %d stored", w.Code, ts.count())
	}
}

func TestValuesSurviveExactly(t *testing.T) {
	ts := newTestServer(t)
	values := []sample{
		num(1, baseTS, "a", 0), num(2, baseTS+1, "a", -12.3456789012345), num(3, baseTS+2, "a", math.MaxFloat64),
		text(4, baseTS+3, "a", ""), text(5, baseTS+4, "a", "P 🚗 'é'\x00"),
	}
	ts.mustPost(deviceA, values...)
	same(t, ts.mustPost(deviceA, values...), ingestResult{5, 0, 5})
	page := get[struct{ Samples []sample }](ts, "/v1/samples")
	same(t, page.Samples, values)
}

func TestConcurrentUploads(t *testing.T) {
	ts := newTestServer(t)
	var wg sync.WaitGroup
	for i := range int64(20) {
		wg.Go(func() {
			if w := ts.post(deviceA, speeds(i*2+1, i*2+2, i*2+3)...); w.Code != http.StatusOK {
				t.Errorf("got %d %s", w.Code, w.Body)
			}
			if w := ts.do("GET", "/v1/state", testConfig.readToken, nil); w.Code != http.StatusOK {
				t.Errorf("got %d %s", w.Code, w.Body)
			}
		})
	}
	wg.Wait()
	same(t, ts.mustPost(deviceA), ingestResult{41, 0, 0})
}

func TestRefusedUploads(t *testing.T) {
	one := func(fields string) string {
		return `{"device":"` + deviceA + `","samples":[{` + fields + `}]}`
	}
	valid := `"ts":1798473600123,"trip":"` + trip1 + `","key":"rpm"`
	var tooMany []sample
	for i := range int64(maxBatch + 1) {
		tooMany = append(tooMany, speeds(i+1)...)
	}
	big := bytes.Repeat([]byte(" "), maxBodyBytes+1)
	for name, c := range map[string]struct {
		body     []byte
		encoding string
		want     int
	}{
		"not JSON":         {[]byte("hi"), "", 400},
		"empty body":       {nil, "", 400},
		"trailing data":    {append(upload(deviceA), "{}"...), "", 400},
		"no samples":       {[]byte(`{"device":"` + deviceA + `"}`), "", 400},
		"bad device":       {upload("pixel"), "", 400},
		"seq missing":      {[]byte(one(valid + `,"num":1`)), "", 400},
		"seq zero":         {[]byte(one(`"seq":0,` + valid + `,"num":1`)), "", 400},
		"no value":         {[]byte(one(`"seq":1,` + valid)), "", 400},
		"both values":      {[]byte(one(`"seq":1,` + valid + `,"num":1,"text":"1"`)), "", 400},
		"number too large": {[]byte(one(`"seq":1,` + valid + `,"num":1e999`)), "", 400},
		"unknown field":    {[]byte(one(`"seq":1,` + valid + `,"num":1,"lat":59.3`)), "", 400},
		"bad key":          {upload(deviceA, num(1, baseTS, "Speed km/h", 1)), "", 400},
		"no ts":            {upload(deviceA, num(1, 0, "rpm", 1)), "", 400},
		"invalid UTF-8":    {[]byte(one(`"seq":1,` + valid + `,"text":"` + "\xff" + `"`)), "", 400},
		"long text":        {upload(deviceA, text(1, baseTS, "a", strings.Repeat("x", maxTextLength+1))), "", 400},
		"one bad sample":   {upload(deviceA, append(speeds(1, 2), num(0, baseTS, "rpm", 1))...), "", 400},
		"too many samples": {upload(deviceA, tooMany...), "", 413},
		"large body":       {big, "", 413},
		"gzip bomb":        {gzipped(bytes.Repeat(big, 50)), "gzip", 413},
		"cut-off gzip":     {gzipped(upload(deviceA, speeds(1)...))[:60], "gzip", 400},
		"not gzip":         {upload(deviceA), "gzip", 400},
		"unknown encoding": {upload(deviceA), "br", 415},
	} {
		t.Run(name, func(t *testing.T) {
			ts := newTestServer(t)
			w := ts.do("POST", "/v1/samples", testConfig.writeToken, c.body, "Content-Encoding", c.encoding)
			if w.Code != c.want {
				t.Errorf("got %d %s, want %d", w.Code, w.Body, c.want)
			}
			if n := ts.count(); n != 0 {
				t.Errorf("%d samples stored", n)
			}
		})
	}
}

func TestFullGzippedBatch(t *testing.T) {
	ts := newTestServer(t)
	var batch []sample
	for i := range int64(maxBatch) {
		batch = append(batch, speeds(i+1)...)
	}
	w := ts.do("POST", "/v1/samples", testConfig.writeToken, gzipped(upload(deviceA, batch...)), "Content-Encoding", "gzip")
	if w.Code != http.StatusOK || ts.count() != maxBatch {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
}
