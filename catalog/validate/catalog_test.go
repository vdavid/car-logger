package main

import (
	"math"
	"os"
	"strings"
	"testing"
)

func load(t *testing.T) *Catalog {
	t.Helper()
	data, err := os.ReadFile("../signals.json")
	if err != nil {
		t.Fatal(err)
	}
	c, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestCatalogIsValid(t *testing.T) {
	for _, p := range Validate(load(t)) {
		t.Error(p)
	}
}

// Every signal needs at least one golden answer that decodes to a value. The expected values are worked out by hand.
func TestGoldenDecodes(t *testing.T) {
	cases := []struct {
		key, answer string
		num         float64
		text        string
		dropped     string
	}{
		{key: "speed_kmh", answer: "41 0D 7A", num: 122},             // 0x7A
		{key: "speed_kmh", answer: "41 0D 00", num: 0},               // standing still is a value
		{key: "rpm", answer: "41 0C 0B FF", num: 767.75},             // 3071 / 4
		{key: "rpm", answer: "41 0C 00 00", num: 0},                  // engine off, car on
		{key: "engine_load_pct", answer: "41 04 80", num: 50.196078}, // 128 * 100 / 255
		{key: "engine_load_pct", answer: "41 04 FF", num: 100},
		{key: "coolant_c", answer: "41 05 66", num: 62},  // 102 - 40
		{key: "outside_c", answer: "41 46 1E", num: -10}, // 30 - 40
		{key: "outside_c", answer: "41 46 00", num: -40, dropped: "out of range"},
		{key: "battery_12v", answer: "41 42 39 D4", num: 14.804}, // 14804 / 1000
		{key: "since_codes_cleared_km", answer: "41 31 07 01", num: 1793},
		{key: "mil", answer: "41 01 00 07 E5 00", text: "off"},
		{key: "mil", answer: "41 01 82 07 E5 00", text: "on"}, // 1000 0010: light on, two codes
		{key: "fault_count", answer: "41 01 82 07 E5 00", num: 2},
		{key: "fault_count", answer: "41 01 00 07 E5 00", num: 0},
		{key: "hv_soc_pct", answer: "41 5B 99", num: 60}, // 153 * 100 / 255
		{key: "hv_soc_pct", answer: "41 5B 00", dropped: "null"},
		{key: "hv_current_a", answer: "61 8A 80 00", num: 0},     // 327.68 - 327.68
		{key: "hv_current_a", answer: "61 8A 88 05", num: 20.53}, // 348.21 - 327.68
		{key: "hv_current_a", answer: "61 8A 61 74", num: -78.2}, // 249.48 - 327.68
		{key: "hv_current_a", answer: "61 8A 00 00", num: -327.68, dropped: "out of range"},
		// Seven lithium cells a block: 0x5000 is 20480 * 79.99 / 65535, 0x5080 is 20608 * 79.99 / 65535.
		{key: "hv_block_min_v", answer: "61 92 50 00 03 50 80 06 08 00 00 00 00 00 00 00 00", num: 24.997256},
		{key: "hv_block_max_v", answer: "61 92 50 00 03 50 80 06 08 00 00 00 00 00 00 00 00", num: 25.153489},
		{key: "hv_block_count", answer: "61 92 50 00 03 50 80 06 08 00 00 00 00 00 00 00 00", num: 8},
		{key: "fuel_l", answer: "61 29 58", num: 44},          // 88 / 2
		{key: "fuel_pct", answer: "61 29 58", num: 97.777778}, // 44 of 45 L
		{key: "fuel_pct", answer: "61 29 2D", num: 50},        // 45 * 10 / 9
		{key: "fuel_l", answer: "61 29 00", dropped: "null"},
		{key: "fuel_pct", answer: "61 29 00", dropped: "null"},
		{key: "odometer_km", answer: "61 28 05 CC DB", num: 380123}, // 5 * 65536 + 0xCC * 256 + 0xDB
		{key: "odometer_km", answer: "61 28 01 E8 A1", num: 125089},
		{key: "odometer_km", answer: "61 28 FF FF FF", dropped: "null"},
		{key: "odometer_km", answer: "61 28 00 00 00", num: 0, dropped: "out of range"},
	}

	type found struct {
		r Request
		s Signal
	}
	signals, covered := map[string]found{}, map[string]bool{}
	for _, r := range load(t).Requests {
		for _, s := range r.Signals {
			signals[s.Key] = found{r, s}
		}
	}
	for _, c := range cases {
		f, ok := signals[c.key]
		if !ok {
			t.Errorf("%s isn't in the catalog", c.key)
			continue
		}
		got, err := Decode(f.r, f.s, c.answer)
		if err != nil {
			t.Errorf("%s %s: %v", c.key, c.answer, err)
			continue
		}
		if math.Abs(got.Num-c.num) > 1e-6 || got.Text != c.text || got.Dropped != c.dropped {
			t.Errorf("%s %s: got %+v, want num %v, text %q, dropped %q", c.key, c.answer, got, c.num, c.text, c.dropped)
		}
		if got.Dropped == "" {
			covered[c.key] = true
		}
	}
	for key := range signals {
		if !covered[key] {
			t.Errorf("%s has no golden decode", key)
		}
	}
}

func TestDecodeRefusesWrongAnswers(t *testing.T) {
	c := load(t)
	for _, r := range c.Requests {
		// 7F: the ECU refused. A refusal must never decode to a number.
		for _, answer := range []string{"7F" + r.Command[:2] + "12", "", "ZZ"} {
			if v, err := Decode(r, r.Signals[0], answer); err == nil {
				t.Errorf("%s %s: %q decoded to %+v", r.Header, r.Command, answer, v)
			}
		}
	}
	odometer := c.Requests[len(c.Requests)-1]
	if v, err := Decode(odometer, odometer.Signals[0], "61 28 05 CC"); err == nil {
		t.Errorf("a cut-off odometer decoded to %+v", v)
	}
}

func TestDecodeSigned(t *testing.T) {
	c, err := Parse([]byte(one(`"signed": false`, `"signed": true`)))
	if err != nil {
		t.Fatal(err)
	}
	got, err := Decode(c.Requests[0], c.Requests[0].Signals[0], "61 28 FF")
	if err != nil || got.Num != -1 {
		t.Errorf("got %+v, %v, want -1", got, err)
	}
}

const valid = `{"version": 1, "requests": [{"header": "7E0", "command": "2128", "tier": "slow", "status": "candidate",
"source": "s", "signals": [{"key": "a_km", "name": "A", "unit": "km", "bit_offset": 0, "bit_length": 8, "signed": false,
"mul": 1, "div": 1, "add": 0}]}]}`

func one(old, new string) string { return strings.Replace(valid, old, new, 1) }

func TestValidateCatches(t *testing.T) {
	if c, err := Parse([]byte(valid)); err != nil || len(Validate(c)) != 0 {
		t.Fatalf("the base case should be valid: %v", err)
	}
	signal := valid[strings.Index(valid, `{"key"`):strings.Index(valid, `]}]}`)]
	request := valid[strings.Index(valid, `{"header"`):strings.LastIndex(valid, `]}`)]
	cases := map[string]string{
		"allowed read-only":     one(`"2128"`, `"04"`),
		"read-only request":     one(`"2128"`, `"3BA700"`),
		"isn't an allowed":      one(`"2128"`, `"30610040"`),
		"allowed":               one(`"2128"`, `"2128\r04"`),
		"7xx address":           one(`"7E0"`, `"7e0"`),
		"unknown tier":          one(`"slow"`, `"often"`),
		"unknown status":        one(`"candidate"`, `"probably"`),
		"doesn't fit":           one(`"candidate"`, `"standard"`),
		"no source":             one(`"source": "s"`, `"source": " "`),
		"required field":        one(`"signed": false,`, ``),
		"snake_case":            one(`"a_km"`, `"aKm"`),
		"key appears twice":     one(signal, signal+","+signal),
		"request appears twice": one(request, request+","+request),
		"partly overlaps":       one(signal, signal+","+strings.NewReplacer(`a_km`, `b_km`, `"bit_offset": 0`, `"bit_offset": 4`).Replace(signal)),
		"outside 1 to 32":       one(`"bit_length": 8`, `"bit_length": 33`),
		"negative":              one(`"bit_offset": 0`, `"bit_offset": -1`),
		"can't be zero":         one(`"div": 1`, `"div": 0`),
		"can't occur":           one(`"add": 0`, `"add": 0, "null_raw": 256`),
		"below max":             one(`"add": 0`, `"add": 0, "min": 5, "max": 5`),
		"no raw value lands":    one(`"add": 0`, `"add": 0, "min": 300`),
		"raw value in range":    one(`"add": 0`, `"add": 0, "map": {"256": "x"}`),
		"one the UI knows":      strings.Replace(one(`"add": 0`, `"add": 0, "map": {"1": "ajar"}`), "a_km", "door_fl", 1),
		"expects text":          one("a_km", "door_fl"),
		"past the 1-byte answer": strings.NewReplacer(`2128`, `010D`, `candidate`, `standard`,
			`"bit_length": 8`, `"bit_length": 16`).Replace(valid),
	}
	for want, doc := range cases {
		c, err := Parse([]byte(doc))
		if err != nil {
			t.Errorf("%s: %v", want, err)
			continue
		}
		if got := strings.Join(Validate(c), "\n"); !strings.Contains(got, want) {
			t.Errorf("want a problem with %q, got %q", want, got)
		}
	}
	for _, doc := range []string{one(`"mul"`, `"mull"`), valid + "{}"} {
		if _, err := Parse([]byte(doc)); err == nil {
			t.Errorf("should not parse: %s", doc)
		}
	}
}
