package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"math"
	"os"
	"slices"
	"strconv"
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
	const blocks = "61 81 50 00 50 80 51 00 51 80 52 00 52 80 53 00 53 80 AE 00 08"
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
		{key: "fuel_loop", answer: "41 03 02 00", text: "closed"},
		{key: "fuel_loop", answer: "41 03 01 00", text: "open, cold"},
		{key: "fuel_trim_short_pct", answer: "41 06 80", num: 0},                                                           // 128 * 100 / 128 - 100
		{key: "fuel_trim_short_pct", answer: "41 06 7A", num: -4.6875},                                                     // 122
		{key: "fuel_trim_long_pct", answer: "41 07 8C", num: 9.375},                                                        // 140
		{key: "coolant_c", answer: "41 05 66", num: 62},                                                                    // 102 - 40
		{key: "outside_c", answer: "61 01 80 00 00 26 00 5A 00 00 00 00 00 00 00 00 00 00 00 00 00 39 1C 80", num: -2},     // 38 - 40
		{key: "system_12v", answer: "61 01 80 00 00 26 00 5A 00 00 00 00 00 00 00 00 00 00 00 00 00 39 1C 80", num: 14.62}, // 14620 / 1000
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
		// Eight blocks, 0x5000 to 0x5380, then what else is in there. Made up.
		{key: "hv_block_1_v", answer: blocks, num: 24.997256}, // 0x5000 * 79.99 / 65535
		{key: "hv_block_2_v", answer: blocks, num: 25.153489}, // 0x5080 * 79.99 / 65535
		{key: "hv_block_3_v", answer: blocks, num: 25.309722}, // 0x5100 * 79.99 / 65535
		{key: "hv_block_4_v", answer: blocks, num: 25.465955}, // 0x5180 * 79.99 / 65535
		{key: "hv_block_5_v", answer: blocks, num: 25.622188}, // 0x5200 * 79.99 / 65535
		{key: "hv_block_6_v", answer: blocks, num: 25.778421}, // 0x5280 * 79.99 / 65535
		{key: "hv_block_7_v", answer: blocks, num: 25.934654}, // 0x5300 * 79.99 / 65535
		{key: "hv_block_8_v", answer: blocks, num: 26.090886}, // 0x5380 * 79.99 / 65535
		{key: "hv_block_1_v", answer: "61 81 00 00", num: 0, dropped: "out of range"},
		{key: "hv_block_1_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 10},
		{key: "hv_block_2_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 11},
		{key: "hv_block_3_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 12},
		{key: "hv_block_4_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 13},
		{key: "hv_block_5_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 14},
		{key: "hv_block_6_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 15},
		{key: "hv_block_7_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 16},
		{key: "hv_block_8_mohm", answer: "61 95 0A 0B 0C 0D 0E 0F 10 11", num: 17},
		{key: "battery_12v_c", answer: "61 41 70 71 40 41 3C 00 00 80", num: 20}, // 60 - 40
		{key: "fuel_l", answer: "61 29 58", num: 44},                             // 88 / 2
		{key: "fuel_pct", answer: "61 29 58", num: 97.777778},                    // 44 of 45 L
		{key: "fuel_pct", answer: "61 29 2D", num: 50},                           // 45 * 10 / 9
		{key: "fuel_l", answer: "61 29 00", dropped: "null"},
		{key: "fuel_pct", answer: "61 29 00", dropped: "null"},
		// Answers of a 2012 Prius v, recorded by OBDb, unless noted.
		{key: "mg1_c", answer: "61 61 4A 32 4A 6A E9", num: 34},       // 74 - 40
		{key: "mg1_rpm", answer: "61 61 4A 32 4A 6A E9", num: -5399},  // 27369 - 32768
		{key: "mg1_rpm", answer: "61 61 34 32 34 91 F4", num: 4596},   // 37364 - 32768
		{key: "mg2_c", answer: "61 62 57 32 6B 80 00", num: 47},       // 87 - 40
		{key: "mg2_rpm", answer: "61 62 57 32 6B 80 00", num: 0},      // standing still is a value
		{key: "mg2_rpm", answer: "61 62 32 32 32 7F FF", num: -1},     // 32767 - 32768
		{key: "mg1_nm", answer: "61 67 7E EB 7F 0C 02", num: -30.5},   // 32524 / 8 - 4096
		{key: "mg2_nm", answer: "61 68 7D 9A 7D AD 00", num: -74.375}, // 32173 / 8 - 4096
		{key: "engine_nm", answer: "61 49 00 00 00 80 00 FF 77 1D 01 07 B5 0E", num: 0},
		{key: "engine_nm", answer: "61 49 00 00 00 80 50 FF 77 1D 01 07 B5 0E", num: 80}, // made up: 32848 - 32768
		{key: "engine_nm", answer: "61 49 00 00 00 00 00 FF 77 1D 01 07 B5 0E", num: -32768, dropped: "out of range"},
		{key: "regen_nm", answer: "61 48 00 17 00 12", num: 18},
		{key: "parking_brake", answer: "61 1F 40", text: "on"},
		{key: "parking_brake", answer: "61 1F 80", text: "off"},                            // only the brake light
		{key: "steering_deg", answer: "61 47 00 00 7C 7D B8", num: -58.4},                  // 32184 / 10 - 3276.8
		{key: "steering_deg", answer: "61 47 02 02 88 83 1F", num: 79.9},                   // 2014 Prius v: 33567 / 10 - 3276.8
		{key: "inverter_c", answer: "61 71 54 37 55 00", num: 44},                          // 84 - 40
		{key: "hv_battery_c", answer: "61 87 3A B3 41 07 45 40 41 F3", num: 15.002934},     // 16647 * 255.9 / 65535 - 50
		{key: "hv_fan_level", answer: "61 8E 88 80", num: 68},                              // 136 / 2
		{key: "catalyst_c", answer: "61 05 3F E6 19 B8 15 81", num: 618.4},                 // 6584 / 10 - 40
		{key: "catalyst_c", answer: "61 05 0F 0A 08 FD", num: 190.1},                       // 2015 Auris: 2301 / 10 - 40
		{key: "cabin_c", answer: "61 21 86", num: 27},                                      // 134 / 4 - 6.5
		{key: "ac_fan_level", answer: "61 3C 12", num: 18},                                 // 2015 Prius v
		{key: "ac_w", answer: "61 7D 92 05 06", num: 300},                                  // 6 * 50
		{key: "tire_pressures_raw", answer: "61 30 A5 A3 A6 A7 00", text: "A5A3A6A700"},    // 2018 Auris
		{key: "tire_temperatures_raw", answer: "61 16 32 32 31 32 00", text: "3232313200"}, // made up
		// Standard values, made up and worked out from the tables of SAE J1979.
		{key: "maf_g_s", answer: "41 10 02 9A", num: 6.66},                // 666 / 100
		{key: "fuel_rate_l_h", answer: "41 5E 00 0F", num: 0.75},          // 15 / 20
		{key: "fuel_rate_l_h", answer: "41 5E 00 00", num: 0},             // engine off is a value
		{key: "o2_b1s1_pump_lambda", answer: "41 34 80 00 80 00", num: 1}, // 32768 * 2 / 65536
		{key: "o2_b1s1_ma", answer: "41 34 80 00 80 00", num: 0},          // 32768 / 256 - 128
		{key: "o2_b1s1_ma", answer: "41 34 7D 70 7F C0", num: -0.25},      // 32704 / 256 - 128
		{key: "timing_deg", answer: "41 0E 98", num: 12},                  // 152 / 2 - 64
		{key: "timing_deg", answer: "41 0E 76", num: -5},                  // 118 / 2 - 64
		{key: "map_kpa", answer: "41 0B 62", num: 98},
		{key: "intake_air_c", answer: "41 0F 34", num: 12}, // 52 - 40
		{key: "throttle_pct", answer: "41 11 33", num: 20}, // 51 * 100 / 255
		{key: "secondary_air", answer: "41 12 04", text: "off"},
		{key: "secondary_air", answer: "41 12 00", dropped: "unmapped"},
		{key: "o2_b1s2_v", answer: "41 15 8C FF", num: 0.7}, // 140 / 200
		{key: "o2_b1s2_trim_pct", answer: "41 15 8C FF", dropped: "null"},
		{key: "o2_b1s2_trim_pct", answer: "41 15 8C 90", num: 12.5}, // 144 * 100 / 128 - 100
		{key: "engine_run_s", answer: "41 1F 02 58", num: 600},
		{key: "o2_b1s1_lambda", answer: "41 24 7F 00 69 00", num: 0.9921875}, // 32512 * 2 / 65536
		{key: "o2_b1s1_v", answer: "41 24 7F 00 69 00", num: 3.28125},        // 26880 * 8 / 65536
		{key: "egr_commanded_pct", answer: "41 2C 66", num: 40},              // 102 * 100 / 255
		{key: "egr_error_pct", answer: "41 2D 78", num: -6.25},               // 120 * 100 / 128 - 100
		{key: "evap_purge_pct", answer: "41 2E 1A", num: 10.196078},          // 26 * 100 / 255
		{key: "fuel_level_obd_pct", answer: "41 2F 99", num: 60},             // 153 * 100 / 255
		{key: "evap_pressure_pa", answer: "41 32 FF 38", num: -50},           // -200 / 4
		{key: "catalyst_b1s1_c", answer: "41 3C 11 94", num: 410},            // 4500 / 10 - 40
		{key: "catalyst_b1s2_c", answer: "41 3E 0F A0", num: 360},            // 4000 / 10 - 40
		{key: "o2_b1s2_trim_short_pct", answer: "41 55 84", num: 3.125},      // 132 * 100 / 128 - 100
		{key: "o2_b1s2_trim_long_pct", answer: "41 56 7E", num: -1.5625},     // 126 * 100 / 128 - 100
		{key: "accelerator_relative_pct", answer: "41 5A 00", num: 0},        // foot off is a value
		{key: "oil_c", answer: "41 5C 78", num: 80},                          // 120 - 40
		{key: "torque_demand_pct", answer: "41 61 7D", num: 0},               // 125 - 125
		{key: "torque_actual_pct", answer: "41 62 AF", num: 50},              // 175 - 125
		{key: "obd_standard", answer: "41 1C 06", num: 6},
		{key: "egr_flow_kpa", answer: "46 31 BD 17 07 D0 00 64 FF FF", num: 20}, // 2000 / 100
		{key: "egr_flow_min_kpa", answer: "46 31 BD 17 07 D0 00 64 FF FF", num: 1},
		{key: "egr_flow_kpa", answer: "46 31 BD 17 00 00 00 00 00 00", dropped: "null"}, // the test hasn't run
		{key: "catalyst_storage", answer: "46 21 A9 86 03 E8 03 20 7F FF", num: 0.305},  // 1000 * 0.000305
		{key: "catalyst_storage_min", answer: "46 21 A9 86 03 E8 03 20 7F FF", num: 0.244},
		{key: "inverter_pump_rpm", answer: "61 75 20 0B B8 46 00 00", num: 3000},
		{key: "inverter_coolant_c", answer: "61 75 20 0B B8 46 00 00", num: 30}, // 70 - 40
		{key: "mil_on_km", answer: "41 21 00 00", num: 0},
		{key: "warmups_since_cleared", answer: "41 30 FF", num: 255},
		{key: "air_pressure_kpa", answer: "41 33 65", num: 101},
		{key: "fuel_type", answer: "41 51 01", num: 1},
		{key: "ethanol_pct", answer: "41 52 0D", num: 5.098039}, // 13 * 100 / 255
		{key: "torque_reference_nm", answer: "41 63 00 8E", num: 142},
		// Made up: test 0B then 0C, both as counts (unit 24), and the other way round.
		{key: "misfires_all_avg", answer: "46 A1 0B 24 00 02 00 00 FF FF A1 0C 24 01 05 00 00 FF FF", num: 2},
		{key: "misfires_all_last", answer: "46 A1 0B 24 00 02 00 00 FF FF A1 0C 24 01 05 00 00 FF FF", num: 261}, // 0x0105
		{key: "misfires_cyl1_avg", answer: "46 A2 0C 24 01 05 00 00 FF FF A2 0B 24 00 02 00 00 FF FF", num: 2},
		{key: "misfires_cyl1_last", answer: "46 A2 0C 24 01 05 00 00 FF FF A2 0B 24 00 02 00 00 FF FF", num: 261}, // 0x0105
		{key: "misfires_cyl2_avg", answer: "46 A3 0B 24 00 02 00 00 FF FF A3 0C 24 01 05 00 00 FF FF", num: 2},
		{key: "misfires_cyl2_last", answer: "46 A3 0B 24 00 02 00 00 FF FF A3 0C 24 01 05 00 00 FF FF", num: 261}, // 0x0105
		{key: "misfires_cyl3_avg", answer: "46 A4 0C 24 01 05 00 00 FF FF A4 0B 24 00 02 00 00 FF FF", num: 2},
		{key: "misfires_cyl3_last", answer: "46 A4 0C 24 01 05 00 00 FF FF A4 0B 24 00 02 00 00 FF FF", num: 261}, // 0x0105
		{key: "misfires_cyl4_avg", answer: "46 A5 0B 24 00 02 00 00 FF FF A5 0C 24 01 05 00 00 FF FF", num: 2},
		{key: "misfires_cyl4_last", answer: "46 A5 0B 24 00 02 00 00 FF FF A5 0C 24 01 05 00 00 FF FF", num: 261},                                        // 0x0105
		{key: "misfires_cyl1_last", answer: "46 A2 0B 24 00 02 00 00 FF FF", dropped: "no record"},                                                       // only the average came
		{key: "misfires_cyl1_last", answer: "46 A2 0B 24 00 02 00 00 FF FF A2 0C 10 01 05 00 00 FF FF", dropped: "no record"},                            // another unit isn't a count
		{key: "misfires_cyl1_last", answer: "46 A2 0B 24 00 02 00 00 FF FF A2 0C 24 01 05 00 00 FF FF A2 0C 24 01 05 00 00 FF FF", dropped: "no record"}, // which of the two?
		{key: "misfires_cyl1_last", answer: "46 A2 0B 24 00 02 00 00 FF FF A2 0C 24 01 05 00 00 FF", dropped: "no record"},                               // a byte short
		{key: "misfires_cyl1_last", answer: "46 A2 0A 0C 24 01 05 00 00 FF", dropped: "no record"},                                                       // the right bytes in the wrong place
		{key: "odometer_km", answer: "61 28 05 CC DB", num: 380123},                                                                                      // 5 * 65536 + 0xCC * 256 + 0xDB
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
	for key, f := range signals {
		if !covered[key] && !f.s.Raw { // Those have TestRawSignals.
			t.Errorf("%s has no golden decode", key)
		}
	}
}

func TestRawSignals(t *testing.T) {
	seen := 0
	for _, r := range load(t).Requests {
		for _, s := range r.Signals {
			if !s.Raw {
				continue
			}
			seen++
			echo := fmt.Sprintf("%02X", mustHex(t, r.Command[:2])+0x40) + r.Command[2:]
			if got, err := Decode(r, s, echo+"00A5ff"); err != nil || got.Text != "00A5FF" {
				t.Errorf("%s: got %+v, %v", s.Key, got, err)
			}
			if got, err := Decode(r, s, echo+strings.Repeat("00", maxRawBytes+1)); err != nil || got.Dropped != "too long" {
				t.Errorf("%s: the server wouldn't take %d characters: %v", s.Key, len(got.Text), err)
			}
		}
	}
	if seen < 80 {
		t.Errorf("only %d raw signals", seen)
	}
}

func mustHex(t *testing.T, s string) int64 {
	t.Helper()
	n, err := strconv.ParseInt(s, 16, 64)
	if err != nil {
		t.Fatal(err)
	}
	return n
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
	odometer := c.Requests[len(c.Requests)-1] // Has to stay the last one.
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

func TestDecodeBits(t *testing.T) {
	c, err := Parse([]byte(one(`"bit_offset": 0, "bit_length": 8`, `"bits": [3, 8, 23]`)))
	if err != nil {
		t.Fatal(err)
	}
	if problems := Validate(c); len(problems) > 0 {
		t.Error(problems)
	}
	for answer, want := range map[string]float64{"61 28 EF 7F FE": 0, "61 28 10 00 00": 4, "61 28 10 00 01": 5, "61 28 00 80 01": 3} {
		if got, err := Decode(c.Requests[0], c.Requests[0].Signals[0], answer); err != nil || got.Num != want {
			t.Errorf("%s: got %+v, %v, want %v", answer, got, err, want)
		}
	}
	if got, err := Decode(c.Requests[0], c.Requests[0].Signals[0], "61 28 10 00"); err == nil {
		t.Errorf("an answer that's too short decoded to %+v", got)
	}
}

// Made-up answers for what only the private catalog knows, in a file next to it. Every decoded signal there needs one that gives a value.
func TestPrivateGoldenDecodes(t *testing.T) {
	data, err := os.ReadFile("../private/signals.json")
	if errors.Is(err, fs.ErrNotExist) {
		t.Skip("no private catalog here")
	}
	if err != nil {
		t.Fatal(err)
	}
	c, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Key, Answer, Text, Dropped string
		Num                        float64
	}
	if data, err = os.ReadFile("../private/golden.json"); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	proven := map[string]bool{}
	for _, r := range c.Requests {
		for _, s := range r.Signals {
			for _, want := range cases {
				if want.Key != s.Key {
					continue
				}
				got, err := Decode(r, s, want.Answer)
				if err != nil || got.Text != want.Text || got.Dropped != want.Dropped || want.Dropped == "" && math.Abs(got.Num-want.Num) > 0.05 {
					t.Errorf("%s: %s gave %+v, %v, want %+v", s.Key, want.Answer, got, err, want)
				}
				proven[s.Key] = proven[s.Key] || want.Dropped == ""
			}
			if !s.Raw && !proven[s.Key] {
				t.Errorf("%s has no golden decode", s.Key)
			}
		}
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
	for n := range 0x100 {
		sub := fmt.Sprintf("%02X", n)
		c, err := Parse([]byte(one(`"7E0"`, `"750", "sub_address": "`+sub+`"`)))
		if err != nil {
			t.Fatal(err)
		}
		if fits := n >= 0x40 || n == 0x2A; fits != (len(Validate(c)) == 0) {
			t.Errorf("sub-address %s: fine is %v, want %v", sub, !fits, fits)
		}
	}
	signal := valid[strings.Index(valid, `{"key"`):strings.Index(valid, `]}]}`)]
	request := valid[strings.Index(valid, `{"header"`):strings.LastIndex(valid, `]}`)]
	cases := map[string]string{
		"allowed read-only":      one(`"2128"`, `"04"`),
		"read-only request":      one(`"2128"`, `"3BA700"`),
		"isn't an allowed":       one(`"2128"`, `"30610040"`),
		"allowed":                one(`"2128"`, `"2128\r04"`),
		"it could be 04,":        one(`"2128"`, `"0142"`),
		"it could be 2F19,":      strings.NewReplacer(`"7E0"`, `"750", "sub_address": "40"`, `2128`, `22F190`).Replace(valid),
		"7xx address":            one(`"7E0"`, `"7e0"`),
		"unknown tier":           one(`"slow"`, `"often"`),
		"unknown status":         one(`"candidate"`, `"probably"`),
		"doesn't fit":            one(`"candidate"`, `"standard"`),
		"no source":              one(`"source": "s"`, `"source": " "`),
		"required field":         one(`"signed": false,`, ``),
		"snake_case":             one(`"a_km"`, `"aKm"`),
		"key appears twice":      one(signal, signal+","+signal),
		"request appears twice":  one(request, request+","+request),
		"partly overlaps":        one(signal, signal+","+strings.NewReplacer(`a_km`, `b_km`, `"bit_offset": 0`, `"bit_offset": 4`).Replace(signal)),
		"outside 1 to 32":        one(`"bit_length": 8`, `"bit_length": 33`),
		"what a screen can show": one(`"source"`, `"only_watched": true, "source"`),
		"different ones":         one(`"bit_offset": 0, "bit_length": 8`, `"bits": [3, 3]`),
		"bits stand in for":      one(`"bit_length": 8`, `"bit_length": 8, "bits": [3, 5]`),
		"overlaps a_km":          one(signal, signal+","+strings.NewReplacer(`a_km`, `b_km`, `"bit_offset": 0, "bit_length": 8`, `"bits": [7, 12]`).Replace(signal)),
		"negative":               one(`"bit_offset": 0`, `"bit_offset": -1`),
		"can't be zero":          one(`"div": 1`, `"div": 0`),
		"can't occur":            one(`"add": 0`, `"add": 0, "null_raw": 256`),
		"below max":              one(`"add": 0`, `"add": 0, "min": 5, "max": 5`),
		"no raw value lands":     one(`"add": 0`, `"add": 0, "min": 300`),
		"raw value in range":     one(`"add": 0`, `"add": 0, "map": {"256": "x"}`),
		"one the UI knows":       strings.Replace(one(`"add": 0`, `"add": 0, "map": {"1": "ajar"}`), "a_km", "door_fl", 1),
		"expects text":           one("a_km", "door_fl"),
		"is for header 750":      one(`"7E0"`, `"7E0", "sub_address": "2A"`),
		"takes only 21xx here":   strings.NewReplacer(`"7E0"`, `"750", "sub_address": "C3"`, `2128`, `22A0AA`).Replace(valid),
		"22xxxx here":            strings.NewReplacer(`"7E0"`, `"750", "sub_address": "40"`, `2128`, `0104`).Replace(valid),
		"only for it":            strings.Replace(valid, `candidate`, `standard`, 1),
		"until this car":         strings.NewReplacer(`2128`, `010D`, `candidate`, `verified`).Replace(valid),
		"answer length of 01FF":  one(`"2128"`, `"01FF"`),
		"at most 64":             one(`a_km`, `a_km`+strings.Repeat("m", 61)),
		"needs a record":         one(`"2128"`, `"06A2"`),
		"record is for":          one(`"add": 0`, `"add": 0, "record": "0B24"`),
		"past the 6-byte":        strings.NewReplacer(`2128`, `06A2`, `"add": 0`, `"add": 0, "record": "0B24"`, `"bit_offset": 0`, `"bit_offset": 41`).Replace(valid),
		"computer takes only":    strings.NewReplacer(`"7E0"`, `"780"`, `2128`, `0101`).Replace(valid),
		"computer is raw":        one(`"7E0"`, `"780"`),
		"needs a sub_add":        one(`"7E0"`, `"750"`),
		"needs the raw answer":   one(`"add": 0`, `"add": 0, "stored": false`),
		"whole answer":           one(`"add": 0`, `"add": 0, "raw": true`),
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

// The same services as the app's gate, minus those the catalog has no use for.
func TestSplit(t *testing.T) {
	catalog := func(split string) string {
		signal := `"name": "Made up", "unit": "", "bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0`
		request := `"header": "7E3", "tier": "quick", "status": "tried", "source": "made up"`
		return `{"version": 1, "requests": [
			{` + request + `, "command": "21F1", "signals": [{"key": "lift", ` + signal + `, "map": {"0": "parked/loose", "1": "up"}, "split": ` + split + `}]},
			{` + request + `, "command": "21F2", "signals": [{"key": "hook", ` + signal + `, "map": {"5": "in", "3": "out"}}]}]}`
	}
	const good = `{"text": "parked/loose", "standing": "parked", "otherwise": "loose", "by": "hook", "says": "in"}`
	check := func(split string) []string {
		c, err := Parse([]byte(catalog(split)))
		if err != nil {
			t.Fatal(err)
		}
		return Validate(c)
	}
	if problems := check(good); len(problems) > 0 {
		t.Error(problems)
	}
	for _, change := range [][2]string{
		{`"text": "parked/loose"`, `"text": "parked"`}, {`"otherwise": "loose"`, `"otherwise": "parked"`}, {`"standing": "parked", `, ``},
		{`"by": "hook"`, `"by": "hood"`}, {`"by": "hook"`, `"by": "lift"`}, {`"says": "in"`, `"says": "on"`},
	} {
		if problems := check(strings.Replace(good, change[0], change[1], 1)); len(problems) != 1 {
			t.Errorf("%s: %v", change[1], problems)
		}
	}
}

func TestCommandPattern(t *testing.T) {
	services := map[string]bool{}
	for n := range 0x10000 {
		command := fmt.Sprintf("%04X", n)
		if commandPattern.MatchString(command) {
			services[command[:2]] = true
		}
		if commandPattern.MatchString(command[:2]) && command[:2] != "03" && command[:2] != "07" {
			t.Fatalf("%s alone is allowed", command[:2])
		}
	}
	if got := slices.Sorted(maps.Keys(services)); !slices.Equal(got, []string{"01", "06", "09", "21"}) {
		t.Errorf("four digits reach the services %v", got)
	}
	for command, want := range map[string]bool{"0600": true, "06A2": true, "0601": true, "0610": true, "063C": true, "0604": false, "0608": false, "0601A2": false, "2F1234": false, "221004": true} {
		if commandPattern.MatchString(command) != want {
			t.Errorf("%s: allowed is %v", command, !want)
		}
	}
}

// CommandGate has the same rule, and says why.
func TestNoOneCharacterMakesItDangerous(t *testing.T) {
	for command, want := range map[string]string{
		"010D": "", "010C": "", "0104": "", "2141": "", "218A": "", "03": "", "07": "", "22A190": "",
		"010D0C": "10D0", "0142": "04", "0146": "04", "0640": "04", "0942": "04", "22F190": "2F19",
	} {
		if got := couldTurnInto(command); got != want {
			t.Errorf("%s could turn into %q, want %q", command, got, want)
		}
	}
	// Whatever the shape of a request, nothing that the rule lets through has a neighbor that clears codes.
	for n := range 0x10000 {
		command := fmt.Sprintf("%04X", n)
		for i := range command {
			for _, odd := range []string{command[:i] + command[i+1:], command[:i+1] + command[i:]} {
				if odd[:2] == "04" && couldTurnInto(command) == "" {
					t.Fatalf("%s could become %s", command, odd)
				}
			}
		}
	}
}
