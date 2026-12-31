package main

import (
	"encoding/hex"
	"fmt"
	"strings"
)

// The results of the car's own self-tests, service 06. The phone reads them by the same rules (SelfTests.kt), and both sides run
// catalog/self-tests-golden.json. The answers are stored whole, as raw_7e0_0631 for monitor 31, so this reads old ones too.

type selfTest struct {
	// TS is when the answer came. The test itself ran some time before that.
	TS int64 `json:"ts"`
	// Monitor, Test, and Scale are in hex, as in SAE J1979: 31, BD, and 17 are the exhaust gas recirculation's flow, in hundredths of a kilopascal.
	Monitor string `json:"monitor"`
	Test    string `json:"test"`
	Scale   string `json:"scale"`
	// Unit is empty for a plain number or a ratio. With a scale that nobody here knows, it's missing, and the numbers are as the car sent them.
	Unit  *string `json:"unit,omitempty"`
	Value float64 `json:"value"`
	// Min and Max are the car's own limits. Missing where the car has none, which it says with the lowest or the highest number there is.
	Min *float64 `json:"min,omitempty"`
	Max *float64 `json:"max,omitempty"`
	// Passed is missing for one that hasn't run: then all three are 0.
	Passed *bool `json:"passed,omitempty"`
}

type scaling struct {
	unit          string
	mul, div, add float64
}

// SAE J1979's unit and scaling IDs. From 80 up, the numbers are signed.
var scalings = map[byte]scaling{
	0x01: {"", 1, 1, 0}, 0x02: {"", 1, 10, 0}, 0x03: {"", 1, 100, 0}, 0x04: {"", 1, 1000, 0}, 0x05: {"", 305, 1e7, 0}, 0x06: {"", 305, 1e6, 0},
	0x07: {"rpm", 1, 4, 0}, 0x08: {"km/h", 1, 100, 0}, 0x09: {"km/h", 1, 1, 0},
	0x0A: {"mV", 122, 1000, 0}, 0x0B: {"V", 1, 1000, 0}, 0x0C: {"V", 1, 100, 0}, 0x0D: {"mA", 1, 256, 0}, 0x0E: {"A", 1, 1000, 0}, 0x0F: {"A", 1, 100, 0},
	0x10: {"ms", 1, 1, 0}, 0x11: {"ms", 100, 1, 0}, 0x12: {"s", 1, 1, 0}, 0x13: {"mΩ", 1, 1, 0}, 0x14: {"Ω", 1, 1, 0}, 0x15: {"kΩ", 1, 1, 0},
	0x16: {"°C", 1, 10, -40}, 0x17: {"kPa", 1, 100, 0}, 0x18: {"kPa", 117, 1e4, 0}, 0x19: {"kPa", 79, 1000, 0}, 0x1A: {"kPa", 1, 1, 0}, 0x1B: {"kPa", 10, 1, 0},
	0x1C: {"°", 1, 100, 0}, 0x1D: {"°", 1, 2, 0}, 0x1E: {"", 305, 1e7, 0}, 0x1F: {"", 1, 20, 0}, 0x20: {"", 1, 256, 0},
	0x21: {"mHz", 1, 1, 0}, 0x22: {"Hz", 1, 1, 0}, 0x23: {"kHz", 1, 1, 0}, 0x24: {"", 1, 1, 0}, 0x25: {"km", 1, 1, 0},
	0x27: {"g/s", 1, 100, 0}, 0x28: {"g/s", 1, 1, 0}, 0x2F: {"%", 1, 100, 0},
	0x81: {"", 1, 1, 0}, 0x82: {"", 1, 10, 0}, 0x83: {"", 1, 100, 0}, 0x84: {"", 1, 1000, 0}, 0x85: {"", 305, 1e7, 0}, 0x86: {"", 305, 1e6, 0},
	0x8A: {"mV", 122, 1000, 0}, 0x8B: {"V", 1, 1000, 0}, 0x8C: {"V", 1, 100, 0}, 0x8D: {"mA", 1, 256, 0}, 0x8E: {"A", 1, 1000, 0},
	0x90: {"ms", 1, 1, 0}, 0x96: {"°C", 1, 10, 0}, 0x99: {"kPa", 1, 10, 0}, 0x9C: {"°", 1, 100, 0}, 0x9D: {"°", 1, 2, 0}, 0xA8: {"g/s", 1, 1, 0},
	0xAF: {"%", 1, 100, 0}, 0xFC: {"kPa", 1, 100, 0}, 0xFD: {"kPa", 1, 1000, 0},
}

// The monitor, the test, and the scale, then two bytes each for the value, the minimum, and the maximum.
const selfTestBytes = 9

// selfTestsOf reads a whole answer without its echo, so the first record lacks its monitor. Nil unless all of it adds up.
func selfTestsOf(ts int64, monitor, text string) []selfTest {
	data, err := hex.DecodeString(monitor + text)
	if err != nil || len(data) == 0 || len(data)%selfTestBytes != 0 {
		return nil
	}
	var all []selfTest
	for ; len(data) > 0; data = data[selfTestBytes:] {
		if data[0] != byte(hexValue(monitor)) {
			return nil
		}
		all = append(all, selfTestOf(ts, data[:selfTestBytes]))
	}
	return all
}

func hexValue(digits string) (n int64) {
	fmt.Sscanf(digits, "%x", &n)
	return n
}

func selfTestOf(ts int64, r []byte) selfTest {
	raw := func(i int) int64 {
		if r[2] >= 0x80 {
			return int64(int16(uint16(r[i])<<8 | uint16(r[i+1])))
		}
		return int64(r[i])<<8 | int64(r[i+1])
	}
	lowest, highest := int64(0), int64(0xFFFF)
	if r[2] >= 0x80 {
		lowest, highest = -0x8000, 0x7FFF
	}
	scale, isKnown := scalings[r[2]]
	if !isKnown {
		scale = scaling{"", 1, 1, 0}
	}
	scaled := func(raw int64) float64 { return float64(raw)*scale.mul/scale.div + scale.add }
	value, least, most := raw(3), raw(5), raw(7)
	hexByte := func(b byte) string { return strings.ToUpper(hex.EncodeToString([]byte{b})) }
	t := selfTest{TS: ts, Monitor: hexByte(r[0]), Test: hexByte(r[1]), Scale: hexByte(r[2]), Value: scaled(value)}
	if isKnown {
		t.Unit = &scale.unit
	}
	if value == 0 && least == 0 && most == 0 {
		return t
	}
	if least != lowest {
		t.Min = new(scaled(least))
	}
	if most != highest {
		t.Max = new(scaled(most))
	}
	t.Passed = new(value >= least && value <= most)
	return t
}
