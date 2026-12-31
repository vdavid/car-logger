package main

import (
	"net/http"
	"strings"
	"testing"
)

func TestAuthOnEveryRoute(t *testing.T) {
	ts := newTestServer(t)
	for _, r := range newAPI(ts.store, testConfig).routes() {
		if r.access == accessOpen {
			if r.path != "/healthz" {
				t.Errorf("%s is open", r.path)
			}
			continue
		}
		target := r.path
		if r.path == "/v1/history" {
			target = historyOfA
		}
		right, wrong := testConfig.readToken, testConfig.writeToken
		if r.access == accessWrite {
			right, wrong = wrong, right
		}
		// The phone may read these two, and nothing else.
		otherToken := http.StatusForbidden
		if r.access == accessEither {
			if r.path != "/v1/history" && r.path != "/v1/health" {
				t.Errorf("the phone may read %s", r.path)
			}
			otherToken = http.StatusOK
		}
		for name, c := range map[string]struct {
			header string
			want   int
		}{
			"none":            {"", 401},
			"unknown":         {"Bearer " + strings.Repeat("x", 32), 401},
			"prefix":          {"Bearer " + right[:31], 401},
			"empty":           {"Bearer ", 401},
			"other scheme":    {"Basic " + right, 401},
			"the other token": {"Bearer " + wrong, otherToken},
		} {
			w := ts.do(r.method, target, "", upload(deviceA, speeds(1)...), "Authorization", c.header)
			if w.Code != c.want {
				t.Errorf("%s %s with %s token = %d, want %d", r.method, r.path, name, w.Code, c.want)
			}
		}
		if ts.count() != 0 {
			t.Fatalf("%s %s stored a sample without permission", r.method, r.path)
		}
		// 404 is the odometer's answer when there's no reading.
		w := ts.do(r.method, target, right, upload(deviceA))
		if w.Code != http.StatusOK && !(r.path == "/v1/odometer" && w.Code == http.StatusNotFound) {
			t.Errorf("%s %s with the right token = %d", r.method, r.path, w.Code)
		}
	}
}

func TestHealth(t *testing.T) {
	ts := newTestServer(t)
	w := ts.do("GET", "/healthz", "", nil)
	if w.Code != http.StatusOK || strings.TrimSpace(w.Body.String()) != `{"status":"ok"}` {
		t.Errorf("got %d %s", w.Code, w.Body)
	}
}

func TestState(t *testing.T) {
	ts := newTestServer(t)
	same(t, get[any](ts, "/v1/state"), map[string]any{"signals": map[string]any{}, "last_seen": nil})
	ts.mustPost(deviceA,
		num(1, 5000, "speed_kmh", 50), num(2, 6000, "speed_kmh", 60), text(3, 5500, "gear", "D"),
		num(4, 4000, "speed_kmh", 40)) // A late, older one must not win.
	ts.mustPost(deviceB, num(1, 5900, "speed_kmh", 59))
	same(t, get[any](ts, "/v1/state"), map[string]any{
		"signals":   map[string]any{"speed_kmh": map[string]any{"num": 60, "ts": 6000}, "gear": map[string]any{"text": "D", "ts": 5500}},
		"last_seen": 6000,
	})
}

func TestOdometerIgnoresRejected(t *testing.T) {
	ts := newTestServer(t)
	rejected := num(1, 9000, "odometer_km_rejected", 999999)
	ts.mustPost(deviceA, rejected)
	if w := ts.do("GET", "/v1/odometer", testConfig.readToken, nil); w.Code != http.StatusNotFound {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
	same(t, get[any](ts, "/v1/odometer/days"), map[string]any{"days": []any{}})

	ts.mustPost(deviceA, num(2, 7000, "odometer_km", 380123), num(3, 8000, "odometer_km", 380124), num(4, 9500, "odometer_km_rejected", 1))
	same(t, get[any](ts, "/v1/odometer"), map[string]any{"km": 380124, "ts": 8000})
	first, last := odometerReading{380123, 7000}, odometerReading{380124, 8000}
	same(t, get[map[string][]odometerDay](ts, "/v1/odometer/days")["days"], []odometerDay{{"1970-01-01", first, last}})
	same(t, get[map[string][]trip](ts, "/v1/trips")["trips"], []trip{{trip1, 7000, 9500, &first, &last}})
}

// In 2026 Stockholm's clocks go forward on 03-29 (a 23-hour day) and back on 10-25 (a 25-hour one).
func TestOdometerDaysAcrossDST(t *testing.T) {
	ts := newTestServer(t)
	km := 100.0
	var seq int64
	at := func(when string) odometerReading {
		seq++
		km++
		r := odometerReading{km, ms(t, when)}
		ts.mustPost(deviceA, num(seq, r.TS, "odometer_km", r.KM))
		return r
	}
	mar28last := at("2026-03-28T23:59:59.999+01:00")
	mar29first := at("2026-03-29T00:00:00+01:00")
	at("2026-03-29T03:00:00+02:00")
	mar29last := at("2026-03-29T23:59:59.999+02:00")
	mar30 := at("2026-03-30T00:00:00+02:00")
	oct24last := at("2026-10-24T23:59:59.999+02:00")
	oct25first := at("2026-10-25T00:00:00+02:00")
	at("2026-10-25T02:30:00+02:00")
	at("2026-10-25T02:30:00+01:00")
	oct25last := at("2026-10-25T23:59:59.999+01:00")
	oct26 := at("2026-10-26T00:00:00+01:00")

	all := []odometerDay{
		{"2026-03-28", mar28last, mar28last}, {"2026-03-29", mar29first, mar29last}, {"2026-03-30", mar30, mar30},
		{"2026-10-24", oct24last, oct24last}, {"2026-10-25", oct25first, oct25last}, {"2026-10-26", oct26, oct26},
	}
	days := func(query string) []odometerDay {
		return get[map[string][]odometerDay](ts, "/v1/odometer/days"+query)["days"]
	}
	same(t, days(""), all)
	same(t, days("?from=2026-03-29&to=2026-03-29"), all[1:2])
	same(t, days("?from=2026-10-25&to=2026-10-25"), all[4:5])
	same(t, days("?from=2026-03-30&to=2026-10-24"), all[2:4])
	same(t, days("?from=2026-04-01&to=2026-04-02"), []odometerDay{})
}

func TestTrips(t *testing.T) {
	ts := newTestServer(t)
	second := func(s sample) sample { s.Trip = trip2; return s }
	ts.mustPost(deviceA,
		num(1, 1000, "rpm", 1), num(2, 2000, "odometer_km", 10), num(3, 3000, "odometer_km", 12), num(4, 4000, "rpm", 1),
		second(num(5, 10000, "rpm", 1)), second(num(6, 11000, "rpm", 2)))
	// A late sample moves the start of a trip that's already stored.
	ts.mustPost(deviceA, num(7, 500, "rpm", 1))
	one := trip{trip1, 500, 4000, &odometerReading{10, 2000}, &odometerReading{12, 3000}}
	two := trip{trip2, 10000, 11000, nil, nil}
	for query, want := range map[string][]trip{
		"": {one, two}, "?from=1970-01-01&to=1970-01-01": {one, two}, "?from=4000": {one, two}, "?from=4001": {two},
		"?to=9999": {one}, "?from=4001&to=9999": {}, "?from=10500&to=10600": {two},
	} {
		same(t, get[map[string][]trip](ts, "/v1/trips"+query)["trips"], want)
	}
}

func TestSamplePages(t *testing.T) {
	ts := newTestServer(t)
	// Equal timestamps across devices and seqs, so a page can end between them.
	ts.mustPost(deviceA, num(1, 1000, "rpm", 1), num(2, 2000, "rpm", 2), num(3, 2000, "rpm", 3), num(4, 2000, "speed_kmh", 4), num(5, 3000, "rpm", 5))
	ts.mustPost(deviceB, num(1, 2000, "rpm", 6), num(2, 2500, "rpm", 7))
	type page struct {
		Samples []storedSample
		Next    string
	}
	walk := func(query string) []float64 {
		got := []float64{}
		for after := ""; ; {
			p := get[page](ts, "/v1/samples?"+query+after)
			for _, s := range p.Samples {
				got = append(got, *s.Num)
			}
			if p.Next == "" {
				return got
			}
			after = "&after=" + p.Next
		}
	}
	for _, limit := range []string{"limit=1", "limit=2", "limit=3", "limit=5000"} {
		same(t, walk(limit), []float64{1, 2, 3, 4, 6, 7, 5})
		same(t, walk("key=rpm&"+limit), []float64{1, 2, 3, 6, 7, 5})
		same(t, walk("key=rpm&from=2000&to=2500&"+limit), []float64{2, 3, 6, 7})
	}
	same(t, walk("key=nothing"), []float64{})
	if p := get[page](ts, "/v1/samples?limit=7"); p.Next != "" {
		t.Error("an exactly full last page has a next cursor")
	}
}

func TestRefusedQueries(t *testing.T) {
	ts := newTestServer(t)
	for _, target := range []string{
		"/v1/odometer/days?from=2026-02-30", "/v1/odometer/days?from=1798473600123", "/v1/odometer/days?form=2026-01-01",
		"/v1/trips?from=yesterday", "/v1/trips?from=2026-01-02&to=2026-01-01", "/v1/trips?from=1&from=2",
		"/v1/samples?limit=0", "/v1/samples?limit=5001", "/v1/samples?after=5", "/v1/samples?after=1-2-3x", "/v1/samples?key=A%20B",
	} {
		if w := ts.do("GET", target, testConfig.readToken, nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s = %d %s", target, w.Code, w.Body)
		}
	}
}

func TestQueryPlansUseIndexes(t *testing.T) {
	ts := newTestServer(t)
	for query, args := range map[string][]any{
		sqlLatestPerKey: nil, sqlLastSeen: nil,
		sqlFirstOdometer: {0, 1}, sqlLastOdometer: {0, 1},
		sqlTrips: {1, 0}, sqlTripFirstOdometer: {0, 1, 1}, sqlTripLastOdometer: {0, 1, 1},
		sqlThrough: {deviceA}, sqlDriveSamples: {"rpm", 0, 1, 1},
		sqlPageAll: {0, 0, 0, 1, 10}, sqlPageByKey: {"rpm", 0, 0, 0, 1, 10},
	} {
		rows, err := ts.store.read.Query("EXPLAIN QUERY PLAN "+query, args...)
		if err != nil {
			t.Fatal(err)
		}
		var plan strings.Builder
		for rows.Next() {
			var id, parent, unused int
			var detail string
			if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
				t.Fatal(err)
			}
			plan.WriteString(detail + "\n")
			scansSamples := strings.HasPrefix(detail, "SCAN s") && !strings.HasPrefix(detail, "SCAN signal_keys")
			if scansSamples || strings.Contains(detail, "TEMP B-TREE") {
				t.Errorf("%s\n%s", query, detail)
			}
		}
		rows.Close()
		t.Logf("%s\n%s", query, plan.String())
	}
}
