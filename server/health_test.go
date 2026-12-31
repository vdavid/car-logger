package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
)

// Everything in here is made up.

func TestSelfTestsMatchThePhones(t *testing.T) {
	data, err := os.ReadFile("../catalog/self-tests-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Answers []struct {
			Monitor, Hex string
			Tests        []map[string]any
		}
		OfThousand [][3]any
	}
	if err := json.Unmarshal(data, &golden); err != nil {
		t.Fatal(err)
	}
	for _, a := range golden.Answers {
		got := selfTestsOf(0, a.Monitor, a.Hex)
		for i := range a.Tests {
			a.Tests[i]["ts"] = 0
		}
		b, _ := json.Marshal(got)
		var plain []map[string]any
		json.Unmarshal(b, &plain)
		if len(plain) == 0 && len(a.Tests) == 0 {
			continue
		}
		same(t, plain, a.Tests)
	}
	if len(golden.OfThousand) != len(scalings) {
		t.Errorf("%d scales in the golden file, and %d here", len(golden.OfThousand), len(scalings))
	}
	for _, s := range golden.OfThousand {
		got := selfTestsOf(0, "31", "BD"+s[0].(string)+"03E803E803E8")
		if len(got) != 1 || got[0].Unit == nil || *got[0].Unit != s[1] || got[0].Value != s[2] {
			t.Errorf("%v: %+v", s, got)
		}
	}
}

type drivePlayer struct{ samples []sample }

func (p *drivePlayer) num(at int64, key string, v float64) {
	p.samples = append(p.samples, num(int64(len(p.samples)+1), baseTS+at*1000, key, v))
}

func (p *drivePlayer) text(at int64, key, v string) {
	p.samples = append(p.samples, text(int64(len(p.samples)+1), baseTS+at*1000, key, v))
}

func healthOf(t *testing.T, p drivePlayer) healthDrive {
	t.Helper()
	ts := newTestServer(t)
	ts.mustPost(deviceA, p.samples...)
	drives := get[struct{ Drives []healthDrive }](ts, "/v1/health").Drives
	if len(drives) != 1 {
		t.Fatalf("%d drives", len(drives))
	}
	return drives[0]
}

// Half an hour: the coolant climbs by a degree every ten seconds up to top, and the engine always runs.
func warmingUp(top float64) (p drivePlayer) {
	for at := int64(0); at <= 1800; at += 5 {
		p.num(at, "rpm", 1200+float64(at%7))
		p.num(at, "speed_kmh", 40+float64(at%3))
		if at%10 == 0 {
			p.num(at, "coolant_c", min(top, 20+float64(at/10)))
		}
	}
	return p
}

func TestHealthOfTheCoolant(t *testing.T) {
	c := healthOf(t, warmingUp(88)).Coolant
	if c.First != 20 || c.Max != 88 || *c.Steady != 88 || *c.To60 != 400 || *c.To80 != 600 || c.LaterS != 1190 || c.LaterColdS != 0 || len(c.Points) != 31 {
		t.Errorf("a healthy one: %+v", c)
	}
	d := healthOf(t, warmingUp(71))
	c = d.Coolant
	if *c.Steady != 71 || c.To80 != nil || c.LaterS != 1190 || c.LaterColdS != 1190 {
		t.Errorf("one that stays cold: %+v", c)
	}
	if d.MovingS != 1800 || d.EngineS != 1800 {
		t.Errorf("%d s moving, %d s of engine", d.MovingS, d.EngineS)
	}
	// Nobody saw how it got warm, so nobody knows how long it took. And a peak isn't steady.
	var p drivePlayer
	for at, v := range map[int64]float64{0: 20, 10: 21, 600: 85, 610: 99, 620: 85, 740: 85} {
		p.num(at, "coolant_c", v)
		p.num(at, "rpm", 1300)
	}
	if c := healthOf(t, p).Coolant; c.To60 != nil || c.To80 != nil || c.Max != 99 || c.Steady != nil {
		t.Errorf("with a hole: %+v", c)
	}
}

func TestHealthOfTheMixture(t *testing.T) {
	var p drivePlayer
	at := func(at int64, loop string, coolant, short, long, lambda float64) {
		p.num(at-1, "rpm", 1300)
		p.text(at, "fuel_loop", loop)
		p.num(at, "coolant_c", coolant)
		p.num(at, "fuel_trim_long_pct", long)
		p.num(at+1, "fuel_trim_short_pct", short)
		p.num(at+1, "o2_b1s1_pump_lambda", lambda)
		p.num(at+2, "rpm", 1310)
	}
	at(10, "open, cold", 20, 30, 30, 0.8)
	at(100, "closed", 40, 20, 20, 0.9)
	at(200, "closed", 70, 2, 6, 1.0)
	at(300, "closed", 75, 4, 8, 1.01)
	at(400, "off", 75, 0, 0, 1.9)
	// The last closed loop is too long ago.
	p.num(600, "fuel_trim_short_pct", 50)
	d := healthOf(t, p)
	same(t, d.Trim, trimHealth{2, 3, 7})
	same(t, d.Lambda, average{2, 1.005})
}

func TestHealthOfTheIdle(t *testing.T) {
	var p drivePlayer
	for i, c := range []struct{ speed, rpm, coolant, air float64 }{{0, 1000, 70, 2.5}, {0, 1010, 70, 3.5}, {30, 2000, 70, 15}, {0, 1000, 30, 6}, {0, 0, 70, 0.2}} {
		at := int64(i) * 200
		p.num(at, "speed_kmh", c.speed)
		p.num(at, "coolant_c", c.coolant)
		p.num(at+1, "rpm", c.rpm)
		p.num(at+2, "maf_g_s", c.air)
		p.num(at+3, "rpm", c.rpm)
	}
	same(t, healthOf(t, p).Idle, idleHealth{2, 3, 1005})
}

func TestHealthOfTheBlocks(t *testing.T) {
	hexOf := func(mv ...int64) (all string) {
		for _, v := range mv {
			all += fmt.Sprintf("%04X", v*65535/79990)
		}
		return all
	}
	var p drivePlayer
	for i := range int64(6) {
		amps, low := 1.0, int64(25_500)
		if i%2 == 1 {
			amps, low = 40, 25_100
		}
		p.num(i*20, "hv_current_a", amps)
		p.text(i*20+1, "raw_7e2_2181", hexOf(25_600, 25_600, 25_600, low, 25_600, 25_600, 25_600, 25_600)+"5000")
	}
	b := healthOf(t, p).Blocks
	near := func(a *average, n int, mv float64) bool { return a != nil && a.N == n && a.Avg > mv-3 && a.Avg < mv+3 }
	if !near(b.Rest, 3, 100) || !near(b.Work, 3, 500) || b.Max < 497 || b.Max > 503 {
		t.Errorf("%+v %+v %d", b.Rest, b.Work, b.Max)
	}
	// Older drives have only the lowest and the highest. What didn't change isn't stored again.
	p = drivePlayer{}
	p.num(0, "hv_current_a", 0)
	p.num(1, "hv_block_min_v", 25.4)
	p.num(1, "hv_block_max_v", 25.6)
	p.num(30, "hv_block_max_v", 25.7)
	p.num(500, "hv_block_max_v", 26)
	b = healthOf(t, p).Blocks
	same(t, b, blockHealth{Rest: &average{2, 250}, Max: 300})
}

func TestHealthOfTheVolts(t *testing.T) {
	var p drivePlayer
	p.num(5, "battery_12v", 14.2)
	p.num(400, "battery_12v", 14.6)
	same(t, healthOf(t, p).V12, voltHealth{2, 14.2, 14.6, 14.4, new(14.2)})
	// From here on it's the adapter's, which may be off by a volt.
	p.text(400, "battery_12v_source", "obd port")
	if v := healthOf(t, p).V12; v != nil {
		t.Errorf("%+v", v)
	}
	p.num(300, "system_12v", 14.5)
	same(t, healthOf(t, p).V12, voltHealth{N: 1, Min: 14.5, Max: 14.5, Avg: 14.5})
}

func TestHealthOfTheRest(t *testing.T) {
	var p drivePlayer
	p.text(40, "raw_7e2_2175", "200BB83000")
	p.text(41, "raw_7e2_2175", "200BB8500000")
	p.text(42, "raw_7e2_2175", "200000400000")
	p.text(43, "raw_7e0_2106", "00077F0000")
	p.text(44, "raw_7e0_0101", "0017A181")
	p.text(45, "raw_7e0_2145", "0100000003000000002000")
	p.text(46, "raw_7e0_2145", "0100000100020000002000")
	p.num(47, "hv_battery_c", 21.26)
	p.num(48, "hv_battery_c", 20)
	p.num(49, "since_codes_cleared_km", 77)
	p.num(49, "warmups_since_cleared", 5)
	p.text(50, "raw_7e0_0631", "BD1707D00064FFFF")
	p.text(51, "raw_7e0_0631", "BD1707D00064FFFF")
	p.text(52, "raw_7e0_0631", "BD1707D10064FFFF")
	p.text(53, "raw_7e2_2195", "0C0C0C0C0C0C0C0D")
	d := healthOf(t, p)
	same(t, d.Heat, heatHealth{Battery: new(21.3), InverterCoolant: new(40.0), Pump: &[2]int{3, 1}})
	if d.Ready.TS != baseTS+44_000 || !slices.Equal(d.Ready.Open, []string{"misfire", "catalyst", "egr"}) || !slices.Equal(d.Ready.Done, []string{"fuel", "components", "oxygen-sensor"}) {
		t.Errorf("%+v", d.Ready)
	}
	same(t, d.Misfires, [4]int64{1, 3, 2, 0})
	same(t, d.Cleared, [2]int64{baseTS + 49_000, 77})
	same(t, d.WarmUps, 5)
	same(t, d.MilliOhm, []int{12, 12, 12, 12, 12, 12, 12, 13})
	if len(d.Tests) != 2 || d.Tests[0].Value != 20 || d.Tests[1].Value != 20.01 || d.Tests[0].TS != baseTS+50_000 {
		t.Errorf("%+v", d.Tests)
	}
}

// One that told nothing is there too, so a page can count how many did.
func TestHealthOfAnEmptyDrive(t *testing.T) {
	var p drivePlayer
	p.num(1, "odometer_km", 100_000)
	d := healthOf(t, p)
	same(t, d, healthDrive{ID: trip1, From: baseTS + 1000, To: baseTS + 1000})
}

func TestHealthFollowsTheUploads(t *testing.T) {
	ts := newTestServer(t)
	if w := ts.do("GET", "/v1/health", testConfig.writeToken, nil); w.Code != http.StatusOK || strings.TrimSpace(w.Body.String()) != `{"drives":[]}` {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if w := ts.do("GET", "/v1/health?device="+deviceA, testConfig.readToken, nil); w.Code != http.StatusBadRequest {
		t.Error(w.Code)
	}
	var samples []sample
	for i := range int64(detailedDrives + 2) {
		s := num(i+1, baseTS+i*3_600_000, "coolant_c", 70)
		s.Trip = fmt.Sprintf("%08x-0000-4000-8000-000000000001", i)
		samples = append(samples, s)
	}
	ts.mustPost(deviceA, samples...)
	for range 2 {
		drives, err := ts.store.driveHealth(t.Context())
		if err != nil || len(drives) != detailedDrives+2 {
			t.Fatal(len(drives), err)
		}
		for i, d := range drives {
			if (d.Coolant.Points != nil) != (i >= 2) {
				t.Errorf("drive %d has %v", i, d.Coolant.Points)
			}
		}
	}
	more := num(1000, samples[0].TS+1000, "coolant_c", 90)
	more.Trip = samples[0].Trip
	ts.mustPost(deviceA, more)
	drives, _ := ts.store.driveHealth(t.Context())
	if drives[0].Coolant.Max != 90 {
		t.Errorf("%+v", drives[0].Coolant)
	}
}
