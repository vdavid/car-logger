package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	deviceA = "aaaaaaaa-0000-4000-8000-000000000001"
	deviceB = "bbbbbbbb-0000-4000-8000-000000000002"
	trip1   = "11111111-0000-4000-8000-000000000001"
	trip2   = "22222222-0000-4000-8000-000000000002"
	baseTS  = int64(1798473600123)
)

var testConfig = config{writeToken: strings.Repeat("w", 32), readToken: strings.Repeat("r", 32)}

type testServer struct {
	t       *testing.T
	store   *store
	handler http.Handler
}

func newTestServer(t *testing.T) *testServer {
	t.Helper()
	s, err := openStore(t.Context(), filepath.Join(t.TempDir(), "car.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := s.close(); err != nil {
			t.Error(err)
		}
	})
	return &testServer{t: t, store: s, handler: newAPI(s, testConfig).handler()}
}

func (ts *testServer) do(method, target, token string, body []byte, header ...string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, bytes.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	ts.handler.ServeHTTP(w, req)
	return w
}

// get decodes a 200 answer into a T.
func get[T any](ts *testServer, target string) T {
	ts.t.Helper()
	w := ts.do("GET", target, testConfig.readToken, nil)
	if w.Code != http.StatusOK {
		ts.t.Fatalf("GET %s = %d %s", target, w.Code, w.Body)
	}
	var v T
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		ts.t.Fatal(err)
	}
	return v
}

func (ts *testServer) post(device string, samples ...sample) *httptest.ResponseRecorder {
	return ts.do("POST", "/v1/samples", testConfig.writeToken, upload(device, samples...))
}

func (ts *testServer) mustPost(device string, samples ...sample) ingestResult {
	ts.t.Helper()
	w := ts.post(device, samples...)
	if w.Code != http.StatusOK {
		ts.t.Fatalf("post = %d %s", w.Code, w.Body)
	}
	var res ingestResult
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		ts.t.Fatal(err)
	}
	return res
}

func (ts *testServer) count() int {
	ts.t.Helper()
	var n int
	if err := ts.store.read.QueryRow("SELECT count(*) FROM samples").Scan(&n); err != nil {
		ts.t.Fatal(err)
	}
	return n
}

func upload(device string, samples ...sample) []byte {
	if samples == nil {
		samples = []sample{}
	}
	b, err := json.Marshal(map[string]any{"device": device, "samples": samples})
	if err != nil {
		panic(err)
	}
	return b
}

func num(seq, ts int64, key string, v float64) sample {
	return sample{Seq: seq, TS: ts, Trip: trip1, Key: key, Num: &v}
}

func text(seq, ts int64, key, v string) sample {
	return sample{Seq: seq, TS: ts, Trip: trip1, Key: key, Text: &v}
}

// speeds makes one sample per seq whose content depends on the seq only.
func speeds(seqs ...int64) []sample {
	var out []sample
	for _, s := range seqs {
		out = append(out, num(s, baseTS+s*1000, "speed_kmh", float64(s)))
	}
	return out
}

func gzipped(b []byte) []byte {
	var buf bytes.Buffer
	w := gzip.NewWriter(&buf)
	w.Write(b)
	w.Close()
	return buf.Bytes()
}

func ms(t *testing.T, stockholmTime string) int64 {
	t.Helper()
	v, err := time.Parse(time.RFC3339, stockholmTime)
	if err != nil {
		t.Fatal(err)
	}
	return v.UnixMilli()
}

func same(t *testing.T, got, want any) {
	t.Helper()
	g, _ := json.Marshal(got)
	w, _ := json.Marshal(want)
	if string(g) != string(w) {
		t.Errorf("got  %s\nwant %s", g, w)
	}
}
