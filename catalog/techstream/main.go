// Command techstream turns lists that ddb2cat made from your own copy of Techstream into catalog/private/signals.json: a second
// catalog of candidates, one raw signal each. It holds no Toyota data itself, and what it writes is private. How: catalog/CLAUDE.md.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

type request struct {
	Header     string   `json:"header"`
	SubAddress string   `json:"sub_address,omitempty"`
	Command    string   `json:"command"`
	Tier       string   `json:"tier"`
	Status     string   `json:"status"`
	Source     string   `json:"source"`
	Personal   bool     `json:"personal,omitempty"`
	Signals    []signal `json:"signals"`
}

type signal struct {
	Key  string `json:"key"`
	Name string `json:"name"`
	Raw  bool   `json:"raw"`
}

type catalog struct {
	Version  int       `json:"version"`
	Requests []request `json:"requests"`
}

// output has the known requests as they are, so nothing in them gets lost here.
type output struct {
	Version  int   `json:"version"`
	Requests []any `json:"requests"`
}

// parameter is a P line: what one group of bits means.
type parameter struct{ name, text string }

// entry is everything the lists say about one request.
type entry struct {
	address, command, ecu, length string
	parameters                    []parameter
	vehicles                      []string
	// Which vehicles' lists have each parameter.
	seenIn map[parameter][]string
}

func (e *entry) id() string { return e.address + " " + e.command }

// pick is a line of the picks file: what to try first, and how often to ask for it later.
type pick struct{ id, tier string }

const maxNameLength = 160

var (
	// What the app may ask behind 750. The validator and the app's gate check it again, and the gate says why.
	subAddress = regexp.MustCompile(`^(2A|[4-9A-F][0-9A-F])$`)

	// Anything that could identify the car or its keys. Better one too many: it only keeps the answer out of the phone's logs.
	personal = regexp.MustCompile(`(?i)\bVIN\b|\bIDs?\b|(?-i:[a-z]ID)|serial|calibrat|\bCVN\b|\bcodes?\b|regist|certif|password|identi|immobili[sz]er|transmitter`)
	// How many fault codes there are says nothing about whose car it is.
	faultCodes = regexp.MustCompile(`(?i)trouble codes?`)
)

// read adds one list to the entries, which stay in the order of the lists.
func read(text string, entries []*entry) ([]*entry, error) {
	known := map[string]*entry{}
	for _, e := range entries {
		known[e.id()] = e
	}
	vehicle, address, ecu := "", "", ""
	entryOf := func(command string) *entry {
		id := address + " " + command
		e := known[id]
		if e == nil {
			e = &entry{address: address, command: command, ecu: ecu, seenIn: map[parameter][]string{}}
			known[id] = e
			entries = append(entries, e)
		}
		if !slices.Contains(e.vehicles, vehicle) {
			e.vehicles = append(e.vehicles, vehicle)
		}
		return e
	}
	for i, line := range strings.Split(strings.TrimRight(text, "\r\n"), "\n") {
		f := strings.Split(strings.TrimRight(line, "\r"), "|")
		if i == 0 {
			if len(f) < 3 || f[0] != "#catalog" || f[1] != "2" {
				return nil, errors.New("not a ddb2cat list of version 2")
			}
			vehicle = strings.TrimPrefix(f[2], "vehicle=")
			continue
		}
		switch f[0] {
		case "B":
			if len(f) < 6 {
				return nil, fmt.Errorf("line %d: a B line has six fields", i+1)
			}
			ecu, address = f[2], f[3]
		case "L":
			if len(f) < 3 {
				return nil, fmt.Errorf("line %d: an L line has three fields", i+1)
			}
			entryOf("21" + f[1]).length = f[2]
		case "P":
			if len(f) < 14 {
				return nil, fmt.Errorf("line %d: a P line has 14 fields", i+1)
			}
			e := entryOf(f[4])
			p := parameter{f[2], describe(f)}
			if e.seenIn[p] == nil {
				e.parameters = append(e.parameters, p)
			}
			if !slices.Contains(e.seenIn[p], vehicle) {
				e.seenIn[p] = append(e.seenIn[p], vehicle)
			}
		}
	}
	return entries, nil
}

// describe says where a parameter is and how to read it: `Bread level [8-15] signed *5/2-40 /10^1 mm {0=none;1=some}`.
func describe(f []string) string {
	text := f[2] + " [" + f[5]
	if f[6] != f[5] {
		text += "-" + f[6]
	}
	text += "]"
	if f[7] == "1" {
		text += " signed"
	}
	if f[13] != "" {
		return text + " {" + f[13] + "}"
	}
	scale := ""
	if f[8] != "1" {
		scale += "*" + f[8]
	}
	if f[9] != "1" {
		scale += "/" + f[9]
	}
	if f[10] != "0" {
		scale += "+" + f[10]
	}
	if f[11] != "0" {
		scale += " /10^" + f[11]
	}
	return strings.TrimRight(text+" "+strings.TrimSpace(strings.ReplaceAll(scale, "+-", "-")+" "+f[12]), " ")
}

func readPicks(text string) ([]pick, error) {
	var picks []pick
	for i, line := range strings.Split(text, "\n") {
		line, _, _ = strings.Cut(line, "#")
		f := strings.Fields(line)
		if len(f) == 0 {
			continue
		}
		if len(f) != 3 {
			return nil, fmt.Errorf("line %d: a pick is an address, a request, and a tier", i+1)
		}
		if !slices.Contains([]string{"medium", "slow", "once"}, f[2]) {
			return nil, fmt.Errorf("line %d: %q isn't a tier for a candidate", i+1, f[2])
		}
		picks = append(picks, pick{f[0] + " " + f[1], f[2]})
	}
	return picks, nil
}

// leaveOut says why a request can't go into the catalog, or nothing.
func leaveOut(e *entry) string {
	header, sub, behind := strings.Cut(e.address, "/")
	switch {
	case header == "":
		return "no address"
	case behind && !subAddress.MatchString(sub):
		return "a computer behind 750 that the app may not ask"
	}
	return ""
}

// isPersonal is also true for a request that the lists don't name: nobody knows what's in it.
func (e *entry) isPersonal() bool {
	for _, p := range e.parameters {
		if personal.MatchString(faultCodes.ReplaceAllString(p.name, "")) {
			return true
		}
	}
	return len(e.parameters) == 0
}

// build puts the picks first, in their order, and then everything else as `once`, in the order of the lists, those without a name last.
func build(entries []*entry, public catalog, picks []pick) (catalog, map[string]string, error) {
	published := map[string]bool{}
	for _, r := range public.Requests {
		address := r.Header
		if r.SubAddress != "" {
			address += "/" + r.SubAddress
		}
		published[address+" "+r.Command] = true
	}
	left := map[string]string{}
	usable := map[string]*entry{}
	for _, e := range entries {
		if published[e.id()] {
			continue
		}
		if why := leaveOut(e); why != "" {
			left[e.id()] = why
			continue
		}
		usable[e.id()] = e
	}
	result := catalog{Version: 1, Requests: []request{}}
	add := func(e *entry, tier string) {
		result.Requests = append(result.Requests, e.request(tier))
		delete(usable, e.id())
	}
	for _, p := range picks {
		e := usable[p.id]
		if e == nil {
			return catalog{}, nil, fmt.Errorf("the pick %s is public already, left out, twice in the picks, or in none of the lists", p.id)
		}
		add(e, p.tier)
	}
	for _, isNamed := range []bool{true, false} {
		for _, e := range entries {
			if usable[e.id()] != nil && isNamed == (len(e.parameters) > 0) {
				add(e, "once")
			}
		}
	}
	return result, left, nil
}

func (e *entry) request(tier string) request {
	header, sub, _ := strings.Cut(e.address, "/")
	var names, texts []string
	for _, p := range e.parameters {
		if !slices.Contains(names, p.name) {
			names = append(names, p.name)
		}
		text := p.text
		if in := e.seenIn[p]; len(in) < len(e.vehicles) {
			text += " (only " + strings.Join(in, ", ") + ")"
		}
		texts = append(texts, text)
	}
	meaning := " Name [bits]: " + strings.Join(texts, "; ")
	if len(names) == 0 {
		names, meaning = []string{"without a name in the lists"}, " No names."
	}
	name := e.ecu + ": " + strings.Join(names, ", ")
	if runes := []rune(name); len(runes) > maxNameLength {
		name = string(runes[:maxNameLength-1]) + "…"
	}
	length := ""
	if e.length != "" {
		length = ", " + e.length + " bytes when whole"
	}
	return request{
		Header: header, SubAddress: sub, Command: e.command, Tier: tier, Status: "candidate",
		Source: "Techstream's list for " + strings.Join(e.vehicles, ", ") + length + "." + meaning, Personal: e.isPersonal(),
		Signals: []signal{{Key: strings.ToLower("raw_" + strings.ReplaceAll(e.address, "/", "_") + "_" + e.command), Name: name, Raw: true}},
	}
}

func run(publicPath, knownPath, picksPath, outPath string, lists []string) error {
	if len(lists) == 0 {
		return errors.New("name at least one list from ddb2cat")
	}
	var public catalog
	if data, err := os.ReadFile(publicPath); err != nil {
		return err
	} else if err := json.Unmarshal(data, &public); err != nil {
		return fmt.Errorf("%s: %w", publicPath, err)
	}
	// They count like public ones: whatever is worked out already is no candidate any more.
	complete := output{Version: 1}
	if knownPath != "" {
		data, err := os.ReadFile(knownPath)
		if err != nil {
			return err
		}
		var known struct{ Requests []json.RawMessage }
		var ids catalog
		if err := errors.Join(json.Unmarshal(data, &known), json.Unmarshal(data, &ids)); err != nil {
			return fmt.Errorf("%s: %w", knownPath, err)
		}
		public.Requests = append(public.Requests, ids.Requests...)
		for _, r := range known.Requests {
			complete.Requests = append(complete.Requests, r)
		}
	}
	var picks []pick
	if picksPath != "" {
		data, err := os.ReadFile(picksPath)
		if err != nil {
			return err
		}
		if picks, err = readPicks(string(data)); err != nil {
			return fmt.Errorf("%s: %w", picksPath, err)
		}
	}
	var entries []*entry
	for _, path := range lists {
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if entries, err = read(string(data), entries); err != nil {
			return fmt.Errorf("%s: %w", path, err)
		}
	}
	result, left, err := build(entries, public, picks)
	if err != nil {
		return err
	}
	for _, r := range result.Requests {
		complete.Requests = append(complete.Requests, r)
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	file, err := os.Create(outPath)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(file)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	if err := errors.Join(encoder.Encode(complete), file.Close()); err != nil {
		return err
	}
	for _, e := range entries {
		if why := left[e.id()]; why != "" {
			fmt.Printf("left out %s (%s): %s\n", e.id(), e.ecu, why)
		}
	}
	kept := 0
	for _, r := range result.Requests {
		if r.Personal {
			kept++
		}
	}
	fmt.Printf("%s: %d requests, %d of them kept out of the logs, %d left out\n", outPath, len(complete.Requests), kept, len(left))
	return nil
}

func main() {
	public := flag.String("public", "signals.json", "the public catalog, whose requests are skipped")
	known := flag.String("known", "", "a private catalog of requests that are worked out already; they go first, as they are")
	picks := flag.String("picks", "", "what to try first: lines of `address request tier`")
	out := flag.String("o", "private/signals.json", "where to write")
	flag.Parse()
	if err := run(*public, *known, *picks, *out, flag.Args()); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
