package main

import (
	"context"
	"database/sql"
	"encoding/hex"
	"math"
	"strings"
)

// What each drive says about the car's health: docs/specs/health.md. Facts only, since the page decides what they mean. Worked out from the stored samples and
// never stored, like the history, so it covers old drives too.

const (
	// A value gets stored when it changes, and at least once a minute while it keeps arriving. Older than this, nobody knows it any more.
	holdsMS = 75_000
	// The engine speed changes all the time while it runs, so there's always a fresh one.
	rpmHoldsMS = 10_000
	// Under it, the engine is starting or stopping.
	runningRPM = 500
	warmC      = 60
	// The thermostat starts to open between 80 and 84 °C.
	openC = 80
	// What the coolant has to hold to count as steady.
	steadyMS = 120_000
	// Any engine needs a while to warm up.
	warmUpMS = 600_000
	// The electronics draw the most while the car wakes up.
	startMS = 120_000
	// With fewer answers that have all blocks, the one with the lowest and the highest block has more to say.
	enoughAnswers = 5
)

// selfTestMonitors are all that the catalog asks for.
var selfTestMonitors = []string{"01", "02", "21", "31", "35", "39", "3A", "3B", "3C", "3D", "81", "A1", "A2", "A3", "A4", "A5"}

func selfTestKey(monitor string) string { return "raw_7e0_06" + strings.ToLower(monitor) }

var healthKeys = func() []string {
	keys := []string{
		"speed_kmh", "rpm", "coolant_c", "outside_c", "fuel_loop", "fuel_trim_short_pct", "fuel_trim_long_pct", "o2_b1s1_pump_lambda", "maf_g_s",
		"hv_current_a", "raw_7e2_2181", "hv_block_min_v", "hv_block_max_v", "raw_7e2_2195", "hv_battery_c", "hv_fan_level",
		"system_12v", "battery_12v", "battery_12v_source", "inverter_c", "mg1_c", "mg2_c", "raw_7e2_2175",
		"raw_7e0_0101", "raw_7e0_2106", "raw_7e0_2145", "since_codes_cleared_km", "warmups_since_cleared",
	}
	for _, monitor := range selfTestMonitors {
		keys = append(keys, selfTestKey(monitor))
	}
	return keys
}()

// average is of how many, and the average itself.
type average struct {
	N   int     `json:"n"`
	Avg float64 `json:"avg"`
}

type sumOf struct {
	n   int
	sum float64
}

func (s *sumOf) add(v float64) { s.n++; s.sum += v }

func (s *sumOf) average(decimals int) *average {
	if s.n == 0 {
		return nil
	}
	return &average{s.n, rounded(s.sum/float64(s.n), decimals)}
}

func rounded(v float64, decimals int) float64 {
	p := math.Pow10(decimals)
	return math.Floor(v*p+0.5) / p
}

type coolantHealth struct {
	N     int     `json:"n"`
	First float64 `json:"first"`
	Max   float64 `json:"max"`
	// Steady is the highest temperature that it kept for two minutes.
	Steady *float64 `json:"steady,omitempty"`
	// To60 and To80 are the seconds from the engine's start until it was that warm. Missing if it was from the start, or if nobody saw it.
	To60 *int64 `json:"to60,omitempty"`
	To80 *int64 `json:"to80,omitempty"`
	// LaterS is how many seconds are known from ten minutes after the engine's start on, and LaterColdS how many of those were below 80 °C.
	LaterS     int64 `json:"laterS"`
	LaterColdS int64 `json:"laterColdS"`
	// Points are seconds from the drive's start and degrees, one a minute, and only for the newest drives.
	Points [][2]int64 `json:"points,omitempty"`
}

type trimHealth struct {
	N int `json:"n"`
	// Averages in percent, over the same moments: closed loop and a warm engine.
	Short float64 `json:"short"`
	Long  float64 `json:"long"`
}

type idleHealth struct {
	N   int     `json:"n"`
	GS  float64 `json:"gs"`
	RPM float64 `json:"rpm"`
}

type blockHealth struct {
	// Millivolts from the lowest to the highest block, on average.
	Rest *average `json:"rest,omitempty"`
	Work *average `json:"work,omitempty"`
	Max  int64    `json:"max"`
}

type voltHealth struct {
	N   int     `json:"n"`
	Min float64 `json:"min"`
	Max float64 `json:"max"`
	Avg float64 `json:"avg"`
	// Start is the lowest of the first two minutes.
	Start *float64 `json:"start,omitempty"`
}

type heatHealth struct {
	// The highest of each, in °C.
	Battery         *float64 `json:"battery,omitempty"`
	Inverter        *float64 `json:"inverter,omitempty"`
	MG1             *float64 `json:"mg1,omitempty"`
	MG2             *float64 `json:"mg2,omitempty"`
	InverterCoolant *float64 `json:"inverterCoolant,omitempty"`
	// Fan is the highest level of the battery's fan.
	Fan *float64 `json:"fan,omitempty"`
	// Pump has the inverter's water pump: how many answers, and in how many it stood still.
	Pump *[2]int `json:"pump,omitempty"`
}

type readyHealth struct {
	TS   int64    `json:"ts"`
	Done []string `json:"done"`
	Open []string `json:"open"`
}

type healthDrive struct {
	ID   string `json:"id"`
	From int64  `json:"from"`
	To   int64  `json:"to"`
	// MovingS and EngineS are the seconds that the car moved and the engine ran, as far as anybody saw it.
	MovingS int64          `json:"movingS"`
	EngineS int64          `json:"engineS"`
	Outside *average       `json:"outside,omitempty"`
	Coolant *coolantHealth `json:"coolant,omitempty"`
	Trim    *trimHealth    `json:"trim,omitempty"`
	Lambda  *average       `json:"lambda,omitempty"`
	Idle    *idleHealth    `json:"idle,omitempty"`
	Blocks  *blockHealth   `json:"blocks,omitempty"`
	// MilliOhm is the last of the car's own numbers per block.
	MilliOhm []int64      `json:"milliohm,omitempty"`
	V12      *voltHealth  `json:"v12,omitempty"`
	Heat     *heatHealth  `json:"heat,omitempty"`
	Ready    *readyHealth `json:"ready,omitempty"`
	Cleared  *[2]int64    `json:"cleared,omitempty"` // When, and the km since the codes were cleared.
	WarmUps  *int64       `json:"warmUps,omitempty"`
	Misfires *[4]int64    `json:"misfires,omitempty"` // The highest of the engine computer's running counts, by cylinder.
	Tests    []selfTest   `json:"tests,omitempty"`
}

// at returns the value of the last point at ts or before, unless it's older than hold.
func at(points []point, ts, hold int64) (point, bool) {
	i := before(points, ts)
	if i < 0 || ts-points[i].ts > hold {
		return point{}, false
	}
	return points[i], true
}

func atLeast(points []point, ts, hold int64, least float64) bool {
	p, ok := at(points, ts, hold)
	return ok && p.num >= least
}

// runs says whether the engine surely ran from before ts until after it.
func runs(rpm []point, ts int64) bool {
	i := before(rpm, ts)
	return i >= 0 && i+1 < len(rpm) && ts-rpm[i].ts <= rpmHoldsMS && rpm[i+1].ts-ts <= rpmHoldsMS && rpm[i].num >= runningRPM && rpm[i+1].num >= runningRPM
}

// secondsWith adds up how long the value held, for all that say yes.
func secondsWith(points []point, yes func(point) bool) int64 {
	var ms int64
	for i, p := range points {
		if i+1 < len(points) && yes(p) {
			if held := points[i+1].ts - p.ts; held <= holdsMS {
				ms += held
			}
		}
	}
	return ms / 1000
}

func highest(points []point) *float64 {
	if len(points) == 0 {
		return nil
	}
	most := points[0].num
	for _, p := range points {
		most = max(most, p.num)
	}
	return new(rounded(most, 1))
}

func reduceHealth(id string, from, to int64, s map[string][]point) healthDrive {
	d := healthDrive{ID: id, From: from, To: to}
	d.MovingS = secondsWith(s["speed_kmh"], func(p point) bool { return p.num > 0 })
	d.EngineS = secondsWith(s["rpm"], func(p point) bool { return p.num > 0 })
	var outside, lambda, short, long, air, idleRPM sumOf
	for _, p := range s["outside_c"] {
		outside.add(p.num)
	}
	d.Outside = outside.average(1)
	d.Coolant = coolantOf(from, s["coolant_c"], s["rpm"])

	isClosed := func(ts int64) bool {
		loop, ok := at(s["fuel_loop"], ts, holdsMS)
		return ok && loop.text == "closed" && atLeast(s["coolant_c"], ts, holdsMS, warmC)
	}
	for _, p := range s["fuel_trim_short_pct"] {
		if learned, ok := at(s["fuel_trim_long_pct"], p.ts, holdsMS); ok && isClosed(p.ts) {
			short.add(p.num)
			long.add(learned.num)
		}
	}
	if short.n > 0 {
		d.Trim = &trimHealth{short.n, short.average(1).Avg, long.average(1).Avg}
	}
	for _, p := range s["o2_b1s1_pump_lambda"] {
		if isClosed(p.ts) && runs(s["rpm"], p.ts) {
			lambda.add(p.num)
		}
	}
	d.Lambda = lambda.average(3)
	for _, p := range s["maf_g_s"] {
		speed, ok := at(s["speed_kmh"], p.ts, holdsMS)
		if rpm, _ := at(s["rpm"], p.ts, rpmHoldsMS); ok && speed.num == 0 && runs(s["rpm"], p.ts) && atLeast(s["coolant_c"], p.ts, holdsMS, warmC) {
			air.add(p.num)
			idleRPM.add(rpm.num)
		}
	}
	if air.n > 0 {
		d.Idle = &idleHealth{air.n, air.average(2).Avg, idleRPM.average(0).Avg}
	}

	d.Blocks = blocksOf(s)
	for _, p := range s["raw_7e2_2195"] {
		if data, err := hex.DecodeString(p.text); err == nil && len(data) >= blocks {
			d.MilliOhm = nil
			for _, milliohms := range data[:blocks] {
				d.MilliOhm = append(d.MilliOhm, int64(milliohms))
			}
		}
	}
	d.V12 = voltsOf(from, s)
	d.Heat = heatOf(s)

	// The second one starts with the same four bytes.
	for _, key := range []string{"raw_7e0_2106", "raw_7e0_0101"} {
		for _, p := range s[key] {
			if r := readyOf(p); r != nil && (d.Ready == nil || r.TS >= d.Ready.TS) {
				d.Ready = r
			}
		}
	}
	if km := s["since_codes_cleared_km"]; len(km) > 0 {
		last := km[len(km)-1]
		d.Cleared = &[2]int64{last.ts, int64(last.num)}
	}
	if warm := s["warmups_since_cleared"]; len(warm) > 0 {
		d.WarmUps = new(int64(warm[len(warm)-1].num))
	}
	for _, p := range s["raw_7e0_2145"] {
		if data, err := hex.DecodeString(p.text); err == nil && len(data) >= 11 {
			if d.Misfires == nil {
				d.Misfires = &[4]int64{}
			}
			for i := range d.Misfires {
				d.Misfires[i] = max(d.Misfires[i], int64(data[3+i]))
			}
		}
	}
	for _, monitor := range selfTestMonitors {
		d.Tests = append(d.Tests, resultsOf(monitor, s[selfTestKey(monitor)])...)
	}
	return d
}

// resultsOf leaves out what only repeats the result before it: the car keeps a result until the test runs again.
func resultsOf(monitor string, answers []point) []selfTest {
	var all []selfTest
	last := map[string]float64{}
	for _, p := range answers {
		for _, t := range selfTestsOf(p.ts, monitor, p.text) {
			if value, ok := last[t.Test]; !ok || value != t.Value {
				all = append(all, t)
			}
			last[t.Test] = t.Value
		}
	}
	return all
}

func coolantOf(from int64, coolant, rpm []point) *coolantHealth {
	if len(coolant) == 0 {
		return nil
	}
	c := coolantHealth{N: len(coolant), First: coolant[0].num, Max: *highest(coolant)}
	for i := range coolant {
		least := coolant[i].num
		for j := i + 1; j < len(coolant) && coolant[j].ts-coolant[j-1].ts <= holdsMS; j++ {
			least = min(least, coolant[j].num)
			if coolant[j].ts-coolant[i].ts >= steadyMS {
				if c.Steady == nil || least > *c.Steady {
					c.Steady = new(least)
				}
				break
			}
		}
	}
	minute := int64(-1)
	for _, p := range coolant {
		if m := (p.ts - from) / minuteMS; m != minute {
			minute = m
			c.Points = append(c.Points, [2]int64{(p.ts - from) / 1000, int64(p.num)})
		}
	}
	start := int64(-1)
	for _, p := range rpm {
		if p.num > 0 {
			start = p.ts
			break
		}
	}
	if start < 0 {
		return &c
	}
	// How long it took is only known if somebody watched all the way.
	last := start
	for i, p := range coolant {
		if p.ts < start {
			continue
		}
		if p.ts-last > holdsMS {
			break
		}
		last = p.ts
		if i == 0 {
			continue
		}
		seconds := (p.ts - start) / 1000
		if c.To60 == nil && c.First < warmC && p.num >= warmC {
			c.To60 = &seconds
		}
		if c.To80 == nil && c.First < openC && p.num >= openC {
			c.To80 = &seconds
		}
	}
	later := coolant[before(coolant, start+warmUpMS)+1:]
	c.LaterS = secondsWith(later, func(point) bool { return true })
	c.LaterColdS = secondsWith(later, func(p point) bool { return p.num < openC })
	return &c
}

func blocksOf(s map[string][]point) *blockHealth {
	type answer struct{ ts, spread int64 }
	var answers []answer
	for _, p := range s["raw_7e2_2181"] {
		if v, ok := blockVolts(p.text); ok {
			low, high := v[0], v[0]
			for _, mv := range v {
				low, high = min(low, mv), max(high, mv)
			}
			answers = append(answers, answer{p.ts, high - low})
		}
	}
	if len(answers) < enoughAnswers {
		// Both come from one answer, and one that didn't change isn't stored again. So the other's last value is still right.
		var pairs []answer
		add := func(ts int64) {
			low, okLow := at(s["hv_block_min_v"], ts, holdsMS)
			high, okHigh := at(s["hv_block_max_v"], ts, holdsMS)
			if okLow && okHigh && high.num >= low.num {
				pairs = append(pairs, answer{ts, milli(high.num - low.num)})
			}
		}
		for _, p := range s["hv_block_min_v"] {
			add(p.ts)
		}
		for _, p := range s["hv_block_max_v"] {
			if q, ok := at(s["hv_block_min_v"], p.ts, 0); !ok || q.ts != p.ts {
				add(p.ts)
			}
		}
		if len(pairs) > len(answers) {
			answers = pairs
		}
	}
	if len(answers) == 0 {
		return nil
	}
	var b blockHealth
	var rest, work sumOf
	for _, a := range answers {
		b.Max = max(b.Max, a.spread)
		switch _, state := currentAt(s["hv_current_a"], a.ts); state {
		case "rest":
			rest.add(float64(a.spread))
		case "work":
			work.add(float64(a.spread))
		}
	}
	b.Rest, b.Work = rest.average(0), work.average(0)
	return &b
}

// voltsOf reads only the car's own number, since the adapter's voltmeter may be off by a volt.
func voltsOf(from int64, s map[string][]point) *voltHealth {
	points := s["system_12v"]
	if len(points) == 0 && len(s["battery_12v_source"]) == 0 {
		// Until version 0.14.0 of the app, this was the car's own too.
		points = s["battery_12v"]
	}
	if len(points) == 0 {
		return nil
	}
	v := voltHealth{Min: points[0].num, Max: points[0].num}
	var all sumOf
	for _, p := range points {
		all.add(p.num)
		v.Min, v.Max = min(v.Min, p.num), max(v.Max, p.num)
		if p.ts-from <= startMS {
			if v.Start == nil || p.num < *v.Start {
				v.Start = new(p.num)
			}
		}
	}
	v.N, v.Avg = all.n, all.average(2).Avg
	v.Min, v.Max = rounded(v.Min, 2), rounded(v.Max, 2)
	if v.Start != nil {
		*v.Start = rounded(*v.Start, 2)
	}
	return &v
}

func heatOf(s map[string][]point) *heatHealth {
	h := heatHealth{
		Battery: highest(s["hv_battery_c"]), Inverter: highest(s["inverter_c"]), MG1: highest(s["mg1_c"]), MG2: highest(s["mg2_c"]), Fan: highest(s["hv_fan_level"]),
	}
	for _, p := range s["raw_7e2_2175"] {
		// By OBDb's list for the Prius v: the pump's rpm in the second and third byte, and the coolant's temperature behind them.
		data, err := hex.DecodeString(p.text)
		if err != nil || len(data) < 4 {
			continue
		}
		if h.Pump == nil {
			h.Pump = &[2]int{}
		}
		h.Pump[0]++
		if data[1] == 0 && data[2] == 0 {
			h.Pump[1]++
		}
		if c := float64(data[3]) - 40; h.InverterCoolant == nil || c > *h.InverterCoolant {
			h.InverterCoolant = &c
		}
	}
	if h == (heatHealth{}) {
		return nil
	}
	return &h
}

// The monitors of service 01's first answer: the bit that says the car has it, and the one that says it isn't through yet.
var monitors = []struct {
	name              string
	has, open         int
	hasByte, openByte int
}{
	{"misfire", 0, 4, 1, 1}, {"fuel", 1, 5, 1, 1}, {"components", 2, 6, 1, 1},
	{"catalyst", 0, 0, 2, 3}, {"heated-catalyst", 1, 1, 2, 3}, {"fuel-vapor", 2, 2, 2, 3}, {"secondary-air", 3, 3, 2, 3},
	{"oxygen-sensor", 5, 5, 2, 3}, {"oxygen-heater", 6, 6, 2, 3}, {"egr", 7, 7, 2, 3},
}

func readyOf(p point) *readyHealth {
	data, err := hex.DecodeString(p.text)
	if err != nil || len(data) < 4 {
		return nil
	}
	r := readyHealth{TS: p.ts, Done: []string{}, Open: []string{}}
	for _, m := range monitors {
		switch {
		case data[m.hasByte]>>m.has&1 == 0:
		case data[m.openByte]>>m.open&1 == 0:
			r.Done = append(r.Done, m.name)
		default:
			r.Open = append(r.Open, m.name)
		}
	}
	return &r
}

func (s *store) driveHealth(ctx context.Context) ([]healthDrive, error) {
	nothing := func(*sql.Tx) error { return nil }
	// The first query takes the view of the database.
	drives, err := driveRecords(ctx, s, &s.health, healthKeys, reduceHealth, func(tx *sql.Tx) error { return tx.QueryRowContext(ctx, "SELECT count(*) FROM devices").Scan(new(int)) }, nothing)
	for i := range drives {
		if c := drives[i].Coolant; c != nil && i < len(drives)-detailedDrives {
			short := *c
			short.Points = nil
			drives[i].Coolant = &short
		}
	}
	return drives, err
}
