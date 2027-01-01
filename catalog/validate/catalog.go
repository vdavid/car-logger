package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type Catalog struct {
	Version  int       `json:"version"`
	Requests []Request `json:"requests"`
}

type Request struct {
	Header     string `json:"header"`
	SubAddress string `json:"sub_address"`
	Command    string `json:"command"`
	Tier       string `json:"tier"`
	Status     string `json:"status"`
	Source     string `json:"source"`
	// Personal keeps the answer out of the phone's logs and the debug server's output: it could identify the car or its keys.
	Personal bool `json:"personal"`
	// OnlyWatched keeps it for the moments when the open screen shows it.
	OnlyWatched bool     `json:"only_watched"`
	Signals     []Signal `json:"signals"`
}

// Signal uses pointers so that a missing field is an error, never a silent zero.
type Signal struct {
	Key       string  `json:"key"`
	Name      string  `json:"name"`
	Unit      *string `json:"unit"`
	BitOffset *int    `json:"bit_offset"`
	BitLength *int    `json:"bit_length"`
	// Bits says which bits make one value when they don't stand next to each other, the highest first. It stands in for BitOffset and BitLength.
	Bits    []int             `json:"bits"`
	Signed  *bool             `json:"signed"`
	Mul     *float64          `json:"mul"`
	Div     *float64          `json:"div"`
	Add     *float64          `json:"add"`
	Min     *float64          `json:"min"`
	Max     *float64          `json:"max"`
	Map     map[string]string `json:"map"`
	NullRaw *int64            `json:"null_raw"`
	// Raw keeps the whole answer as hex text, for a request whose decoding isn't certain. Then there's nothing else to set.
	Raw bool `json:"raw"`
	// Record picks one record of a service 06 answer by its test ID and its unit's ID. The bits count from its value.
	Record string `json:"record"`
	// Stored is false for a value that the page gets and nobody keeps, since the raw answer next to it has it already.
	Stored *bool `json:"stored"`
	// Split is for a code that stands for two things.
	Split *Split `json:"split"`
}

// Split says how to tell them apart: Standing can only be true while the car stands, and then the signal By says Says. The app believes that only
// once it has held on the road (Splits.kt). Until then, and whenever it isn't sure, the reading stays at Text.
type Split struct {
	Text      string `json:"text"`
	Standing  string `json:"standing"`
	Otherwise string `json:"otherwise"`
	By        string `json:"by"`
	Says      string `json:"says"`
}

const (
	// David allowed reading it. The app asks it only while the car stands.
	airbagHeader = "780"

	maxFastRequests = 3
	// The server takes keys up to 64 characters, and texts up to 1,000.
	maxKeyLength = 64
	maxRawBytes  = 500
	// A service 06 record: monitor, test, and unit ID, then two bytes each for the value, the minimum, and the maximum.
	recordBytes = 9
)

var (
	headerPattern = regexp.MustCompile(`^7[0-9A-F]{2}$`)
	keyPattern    = regexp.MustCompile(`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`)
	// Behind header 750. The app's gate says why. 2A is tire pressure, 40 the body.
	subAddressPattern = regexp.MustCompile(`^(2A|[4-9A-F][0-9A-F])$`)
	shortReadPattern  = regexp.MustCompile(`^21[0-9A-F]{2}$`)
	longReadPattern   = regexp.MustCompile(`^22[0-9A-F]{4}$`)
	recordPattern     = regexp.MustCompile(`^[0-9A-F]{4}$`)
	// The only services this car may ever be asked for. The app's gate says why 0604 and 0608 are out.
	commandPattern = regexp.MustCompile(`^(01[0-9A-F]{2}|03|06([1-9A-F][0-9A-F]|0[0-35-79A-F])|07|09[0-9A-F]{2}|21[0-9A-F]{2}|22[0-9A-F]{4})$`)

	tiers    = []string{"fast", "quick", "medium", "slow", "once"}
	statuses = []string{"standard", "verified", "tried", "candidate"}

	openClosed = []string{"open", "closed"}
	onOff      = []string{"on", "off"}
	lockWords  = []string{"locked", "unlocked"}
	// What the UI expects from the text signals.
	textValues = map[string][]string{
		"mil": {"on", "off"}, "gear": {"P", "R", "N", "D", "B", "P/N"}, "parking_brake": {"on", "off"},
		"door_fl": openClosed, "door_fr": openClosed, "door_rl": openClosed, "door_rr": openClosed,
		"tailgate": openClosed, "hood": openClosed,
		"locks": lockWords, "locks_more": lockWords,
		"lights": {"off", "position", "low", "high"}, "fog_front": onOff, "fog_rear": onOff, "brake_lights": onOff,
		"turn": {"off", "left", "right", "hazard"}, "belt_driver": onOff, "belt_passenger": onOff,
	}

	// Data bytes in the answer to each service 01 PID the catalog uses, from SAE J1979.
	standardLengths = map[string]int{
		"0100": 4, "0101": 4, "0102": 2, "0103": 2, "0104": 1, "0105": 1, "0106": 1, "0107": 1, "010B": 1, "010C": 2,
		"010D": 1, "010E": 1, "010F": 1, "0110": 2, "0111": 1, "0112": 1, "0113": 1, "0115": 2, "011C": 1, "011F": 2,
		"0120": 4, "0121": 2, "0124": 4, "012C": 1, "012D": 1, "012E": 1, "012F": 1, "0130": 1, "0131": 2, "0132": 2,
		"0133": 1, "0134": 4, "013C": 2, "013E": 2, "0140": 4, "0141": 4, "0142": 2, "0143": 2, "0144": 2, "0145": 1,
		"0146": 1, "0147": 1, "0149": 1, "014A": 1, "014C": 1, "014D": 2, "014E": 2, "0151": 1, "0152": 1, "0155": 1,
		"0156": 1, "015A": 1, "015B": 1, "015C": 1, "015E": 2, "0160": 4, "0161": 1, "0162": 1, "0163": 2, "0164": 5,
		"0165": 2, "0180": 4,
	}
)

func Parse(data []byte) (*Catalog, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var c Catalog
	if err := dec.Decode(&c); err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errors.New("content after the catalog object")
	}
	return &c, nil
}

// Validate returns every problem, so one run is enough to fix them all.
func Validate(c *Catalog) []string {
	var problems []string
	report := func(where, format string, args ...any) {
		problems = append(problems, where+": "+fmt.Sprintf(format, args...))
	}

	if c.Version != 1 {
		report("catalog", "version is %d, expected 1", c.Version)
	}
	if len(c.Requests) == 0 {
		report("catalog", "no requests")
	}

	requests, keys, fast := map[string]bool{}, map[string]bool{}, 0
	for _, r := range c.Requests {
		where := r.Header + " " + r.Command
		if r.SubAddress != "" {
			where = r.Header + "/" + r.SubAddress + " " + r.Command
			if r.Header != "750" {
				report(where, "sub_address is for header 750, and only for it")
			}
			if !subAddressPattern.MatchString(r.SubAddress) {
				report(where, "sub_address is 2A, or 40 to FF")
			}
			if r.SubAddress != "2A" && r.SubAddress != "40" && !shortReadPattern.MatchString(r.Command) {
				report(where, "takes only 21xx here")
			} else if !shortReadPattern.MatchString(r.Command) && !longReadPattern.MatchString(r.Command) {
				report(where, "takes only 21xx or 22xxxx here")
			}
		} else if r.Header == "750" {
			report(where, "header 750 needs a sub_address")
		}
		if !headerPattern.MatchString(r.Header) {
			report(where, "header isn't an 11-bit 7xx address in uppercase hex")
		}
		if r.Header == airbagHeader {
			if !shortReadPattern.MatchString(r.Command) {
				report(where, "the airbag computer takes only 21xx")
			}
			if r.Status == "candidate" && slices.ContainsFunc(r.Signals, func(s Signal) bool { return !s.Raw }) {
				report(where, "a candidate from the airbag computer is raw")
			}
		}
		if !commandPattern.MatchString(r.Command) {
			report(where, "command isn't an allowed read-only request")
		}
		if dangerous := couldTurnInto(r.Command); dangerous != "" {
			report(where, "with one character lost or doubled, it could be %s, which changes something", dangerous)
		}
		if requests[where] {
			report(where, "request appears twice")
		}
		requests[where] = true
		if !slices.Contains(tiers, r.Tier) {
			report(where, "unknown tier %q", r.Tier)
		}
		if r.Tier == "fast" {
			fast++
		}
		if !slices.Contains(statuses, r.Status) {
			report(where, "unknown status %q", r.Status)
		}
		if strings.HasPrefix(r.Command, "01") {
			if r.Status != "standard" && r.Status != "candidate" {
				report(where, "status %q doesn't fit: service 01 is standard, or a candidate until this car answers", r.Status)
			}
			if _, known := standardLengths[r.Command]; !known {
				report(where, "add the answer length of %s to standardLengths", r.Command)
			}
		} else if r.Status == "standard" {
			report(where, "status %q doesn't fit: standard is for service 01, and only for it", r.Status)
		}
		if strings.TrimSpace(r.Source) == "" {
			report(where, "no source")
		}
		if len(r.Signals) == 0 {
			report(where, "no signals")
		}
		if r.OnlyWatched && (r.Status == "candidate" || !slices.ContainsFunc(r.Signals, func(s Signal) bool { return !s.Raw })) {
			report(where, "only_watched is for what works and what a screen can show")
		}
		for i, s := range r.Signals {
			at := where + " " + s.Key
			if !keyPattern.MatchString(s.Key) || len(s.Key) > maxKeyLength {
				report(at, "key isn't snake_case of at most %d characters", maxKeyLength)
			}
			if keys[s.Key] {
				report(at, "key appears twice")
			}
			keys[s.Key] = true
			for _, p := range signalProblems(r, s) {
				report(at, "%s", p)
			}
			for _, other := range r.Signals[:i] {
				if partlyOverlaps(s, other) {
					report(at, "partly overlaps %s", other.Key)
				}
			}
		}
	}
	for _, r := range c.Requests {
		for _, s := range r.Signals {
			if s.Split != nil {
				for _, p := range splitProblems(c, s) {
					report(r.Header+" "+r.Command+" "+s.Key, "%s", p)
				}
			}
		}
	}
	if fast > maxFastRequests {
		report("catalog", "%d fast requests, at most %d keep up with the adapter", fast, maxFastRequests)
	}
	return problems
}

// Services that change something, and how many bytes the shortest whole request of each may have. The same as in the app's CommandGate.
var changing = map[string]int{
	"04": 1, "08": 2, "10": 2, "11": 2, "14": 2, "27": 2, "28": 2, "2E": 2, "2F": 2, "30": 2, "31": 2, "34": 2, "35": 2, "36": 2, "37": 1, "3B": 2,
	"3D": 2, "85": 2,
}

// couldTurnInto returns what an adapter would send in place of command with one character lost or doubled, if that changes something. It takes the last of
// an odd number of digits as a count of answers.
func couldTurnInto(command string) string {
	for i := range command {
		for _, odd := range []string{command[:i] + command[i+1:], command[:i+1] + command[i:]} {
			sent := odd[:len(odd)/2*2]
			if len(sent) < 2 {
				continue
			}
			if least, ok := changing[sent[:2]]; ok && len(sent)/2 >= least {
				return sent
			}
		}
	}
	return ""
}

func signalProblems(r Request, s Signal) []string {
	if s.Raw {
		if s.Name == "" {
			return []string{"a required field is missing"}
		}
		if s.Unit != nil || s.BitOffset != nil || s.BitLength != nil || s.Bits != nil || s.Signed != nil || s.Mul != nil || s.Div != nil ||
			s.Add != nil || s.Min != nil || s.Max != nil || s.Map != nil || s.NullRaw != nil || s.Record != "" || s.Split != nil || s.Stored != nil {
			return []string{"a raw signal is the whole answer, so it takes only a key and a name"}
		}
		if _, isText := textValues[s.Key]; isText {
			return []string{"the UI expects words here, so it can't be raw"}
		}
		return nil
	}
	if s.Name == "" || s.Unit == nil || s.Signed == nil || s.Mul == nil || s.Div == nil || s.Add == nil {
		return []string{"a required field is missing"}
	}
	if s.Bits != nil {
		if s.BitOffset != nil || s.BitLength != nil {
			return []string{"bits stand in for bit_offset and bit_length"}
		}
		sorted := slices.Sorted(slices.Values(s.Bits))
		if len(s.Bits) < 2 || len(s.Bits) > 32 || sorted[0] < 0 || len(slices.Compact(sorted)) != len(s.Bits) {
			return []string{"bits are 2 to 32 different ones"}
		}
	} else if s.BitOffset == nil || s.BitLength == nil {
		return []string{"a required field is missing"}
	} else if *s.BitLength < 1 || *s.BitLength > 32 {
		return []string{"bit_length is outside 1 to 32"}
	}
	bits := bitsOf(s)
	if *s.Div == 0 || *s.Mul == 0 {
		return []string{"mul and div can't be zero"}
	}

	var problems []string
	if s.Stored != nil && (*s.Stored || !slices.ContainsFunc(r.Signals, func(other Signal) bool { return other.Raw })) {
		problems = append(problems, "stored is only ever false, and needs the raw answer next to it")
	}
	add := func(format string, args ...any) { problems = append(problems, fmt.Sprintf(format, args...)) }

	if s.BitOffset != nil && *s.BitOffset < 0 {
		add("bit_offset is negative")
	}
	// An ISO-TP message holds at most 4,095 bytes, echo included.
	limit := 4095 - len(r.Command)/2
	if strings.HasPrefix(r.Command, "01") {
		limit = standardLengths[r.Command]
	}
	if selfTest := strings.HasPrefix(r.Command, "06"); selfTest {
		limit = recordBytes - 3
		if !recordPattern.MatchString(s.Record) {
			add("needs a record, the test and the unit ID in hex, since service 06 promises no order")
		}
	} else if s.Record != "" {
		add("record is for service 06")
	}
	if last := slices.Max(bits); last >= limit*8 {
		add("ends at bit %d, past the %d-byte answer", last+1, limit)
	}

	rawMin, rawMax := rawRange(s)
	if s.NullRaw != nil && (*s.NullRaw < rawMin || *s.NullRaw > rawMax) {
		add("null_raw %d can't occur in %d bits", *s.NullRaw, len(bits))
	}
	if s.Min != nil && s.Max != nil && *s.Min >= *s.Max {
		add("min isn't below max")
	}
	low, high := scale(s, rawMin), scale(s, rawMax)
	if low > high {
		low, high = high, low
	}
	if s.Min != nil && *s.Min > high || s.Max != nil && *s.Max < low {
		add("no raw value lands between min and max")
	}

	wanted, isText := textValues[s.Key]
	if isText && len(s.Map) == 0 {
		add("needs a map, since the UI expects text")
	}
	for raw, text := range s.Map {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || strconv.FormatInt(n, 10) != raw || n < rawMin || n > rawMax {
			add("map key %q isn't a raw value in range", raw)
		}
		if text == "" || isText && !slices.Contains(wanted, text) {
			add("map value %q isn't one the UI knows", text)
		}
	}
	return problems
}

func splitProblems(c *Catalog, s Signal) []string {
	var problems []string
	has := func(m map[string]string, text string) bool {
		for _, t := range m {
			if t == text {
				return true
			}
		}
		return false
	}
	split := *s.Split
	if !has(s.Map, split.Text) {
		problems = append(problems, fmt.Sprintf("split: the map has no %q", split.Text))
	}
	if split.Standing == "" || split.Otherwise == "" || split.Standing == split.Otherwise {
		problems = append(problems, "split: standing and otherwise are the two things it can be")
	}
	if wanted, isText := textValues[s.Key]; isText && !(slices.Contains(wanted, split.Standing) && slices.Contains(wanted, split.Otherwise)) {
		problems = append(problems, "split: into something the UI doesn't know")
	}
	for _, r := range c.Requests {
		for _, by := range r.Signals {
			if by.Key == split.By && by.Key != s.Key && has(by.Map, split.Says) {
				return problems
			}
		}
	}
	return append(problems, fmt.Sprintf("split: no signal %s that can say %q", split.By, split.Says))
}

// bitsOf lists the bits of the raw value, the highest first. Nil if the catalog doesn't say.
func bitsOf(s Signal) []int {
	if s.Bits != nil || s.BitOffset == nil || s.BitLength == nil {
		return s.Bits
	}
	bits := make([]int, max(0, *s.BitLength))
	for i := range bits {
		bits[i] = *s.BitOffset + i
	}
	return bits
}

func rawRange(s Signal) (int64, int64) {
	length := len(bitsOf(s))
	if *s.Signed {
		return -(int64(1) << (length - 1)), int64(1)<<(length-1) - 1
	}
	return 0, int64(1)<<length - 1
}

func scale(s Signal, raw int64) float64 { return float64(raw)**s.Mul / *s.Div + *s.Add }

// partlyOverlaps allows two signals on exactly the same bits: one raw value in two units.
func partlyOverlaps(a, b Signal) bool {
	first, second := bitsOf(a), bitsOf(b)
	if a.Record != b.Record || slices.Equal(first, second) {
		return false
	}
	return slices.ContainsFunc(first, func(bit int) bool { return slices.Contains(second, bit) })
}

// Value is one decoded signal. Dropped says why there's no value to store.
type Value struct {
	Num     float64
	Text    string
	Dropped string
}

// Decode is the reference for how the app reads an answer: the reassembled payload, echo included, with no CAN ID
// and no ISO-TP length bytes.
func Decode(r Request, s Signal, answer string) (Value, error) {
	payload, err := hex.DecodeString(strings.ReplaceAll(answer, " ", ""))
	if err != nil {
		return Value{}, err
	}
	echo, err := hex.DecodeString(r.Command)
	if err != nil {
		return Value{}, err
	}
	echo[0] += 0x40
	if !bytes.HasPrefix(payload, echo) {
		return Value{}, fmt.Errorf("answer % X doesn't start with % X", payload, echo)
	}
	data := payload[len(echo):]
	if s.Raw {
		if len(data) == 0 {
			return Value{}, errors.New("answer is too short")
		}
		if len(data) > maxRawBytes {
			return Value{Dropped: "too long"}, nil
		}
		return Value{Text: strings.ToUpper(hex.EncodeToString(data))}, nil
	}
	if s.Record != "" {
		if data = record(s.Record, data); data == nil {
			return Value{Dropped: "no record"}, nil
		}
	}
	bits := bitsOf(s)
	if slices.Max(bits) >= len(data)*8 {
		return Value{}, errors.New("answer is too short")
	}
	var raw int64
	for _, bit := range bits {
		raw = raw<<1 | int64(data[bit/8]>>(7-bit%8)&1)
	}
	if *s.Signed && raw>>(len(bits)-1) == 1 {
		raw -= int64(1) << len(bits)
	}
	if s.NullRaw != nil && raw == *s.NullRaw {
		return Value{Dropped: "null"}, nil
	}
	if len(s.Map) > 0 {
		if text, ok := s.Map[strconv.FormatInt(raw, 10)]; ok {
			return Value{Text: text}, nil
		}
		return Value{Dropped: "unmapped"}, nil
	}
	num := scale(s, raw)
	if math.IsNaN(num) || s.Min != nil && num < *s.Min || s.Max != nil && num > *s.Max {
		return Value{Num: num, Dropped: "out of range"}, nil
	}
	return Value{Num: num}, nil
}

// record finds the one service 06 record with this test and unit ID, and returns it from its value on. The data starts
// after the monitor's ID, which comes again in front of every further record.
func record(id string, data []byte) []byte {
	if len(data)%recordBytes != recordBytes-1 {
		return nil
	}
	var found []byte
	for i := 0; i < len(data); i += recordBytes {
		if strings.EqualFold(hex.EncodeToString(data[i:i+2]), id) {
			if found != nil {
				return nil
			}
			found = data[i+2 : i+recordBytes-1]
		}
	}
	return found
}
