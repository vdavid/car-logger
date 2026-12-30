package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Every ECU, request, and name here is made up.
const toaster = `#catalog|2|vehicle=AAAA|region=XX|model=TOASTER
B|TOAST|Toaster|7D9|21F0|KWP
L|F0|3
L|F1|1
L|F7|2
P||Bread level||21F0|0|7|0|5|2|-40|1|mm|
P||Crumb tray||21F0|8|8|0|1|1|0|0||0=out;1=in
P||Heat||21F1|0|0|1|1|1|0|0||
P||Known one||21F2|0|0|0|1|1|0|0||
P||Toaster serial number||21F3|0|7|0|1|1|0|0||
P||Key code of the lid||21F4|0|7|0|1|1|0|0||
P||Keep idle||21F5|0|7|0|1|1|0|0||
D|B9999|Burnt
B|LID|Lid|750/40|21F0|KWP
P||Lid||21F0|0|0|0|1|1|0|0||
B|PLUG|Plug|750/1F|21F0|KWP
P||Plug||21F0|0|0|0|1|1|0|0||
B|BAG|Bag|780|21F0|KWP
P||Bag||21F0|0|0|0|1|1|0|0||
B|LOST|Lost||21F0|KWP
P||Lost||21F0|0|0|0|1|1|0|0||
`

const newer = `#catalog|2|vehicle=BBBB|region=XX|model=TOASTER
B|TOAST|Toaster|7D9|21F0|KWP
P||Bread level||21F0|0|7|0|5|2|-40|1|mm|
P||Timer||21F0|16|23|0|1|1|0|0|s|
P||Glow||21F6|0|0|0|1|1|0|0||
`

const public = `{"version": 1, "requests": [{"header": "7D9", "command": "21F2", "signals": []}]}`

func TestRun(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	lists := []string{write("a.txt", toaster), write("b.txt", newer)}
	out := filepath.Join(dir, "private", "signals.json")
	picks := write("picks.txt", "# first\n750/40 21F0 medium\n\n7D9 21F6 slow # glows\n")
	if err := run(write("public.json", public), "", picks, out, lists); err != nil {
		t.Fatal(err)
	}

	data, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	var c catalog
	if err := json.Unmarshal(data, &c); err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, r := range c.Requests {
		got = append(got, r.Signals[0].Key+" "+r.Tier)
	}
	if want := "raw_750_40_21f0 medium, raw_7d9_21f6 slow, raw_7d9_21f0 once, raw_7d9_21f1 once, raw_7d9_21f3 once, raw_7d9_21f4 once, " +
		"raw_7d9_21f5 once, raw_780_21f0 once, raw_7d9_21f7 once"; strings.Join(got, ", ") != want {
		t.Errorf("got %s\nwant %s", strings.Join(got, ", "), want)
	}
	for i, want := range []bool{false, false, false, false, true, true, false, false, true} {
		if r := c.Requests[i]; r.Personal != want {
			t.Errorf("%s: personal is %v", r.Signals[0].Key, r.Personal)
		}
	}
	if last := c.Requests[8]; last.Source != "Techstream's list for AAAA, 2 bytes when whole. No names." || last.Signals[0].Name != "Toaster: without a name in the lists" {
		t.Errorf("got %+v", last)
	}
	bread := c.Requests[2]
	if want := "Techstream's list for AAAA, BBBB, 3 bytes when whole. Name [bits]: Bread level [0-7] *5/2-40 /10^1 mm; " +
		"Crumb tray [8] {0=out;1=in} (only AAAA); Timer [16-23] s (only BBBB)"; bread.Source != want {
		t.Errorf("got  %s\nwant %s", bread.Source, want)
	}
	if bread.Signals[0].Name != "Toaster: Bread level, Crumb tray, Timer" {
		t.Errorf("got %s", bread.Signals[0].Name)
	}

	// The same validator as for the public one.
	if text, err := exec.Command("go", "run", "../validate", out).CombinedOutput(); err != nil {
		t.Errorf("%v: %s", err, text)
	}

	for _, bad := range []string{"7D9 21F2 once", "750/1F 21F0 once", "7D9 21FF once", "7D9 21F1 once\n7D9 21F1 once", "7D9 21F1 fast", "7D9 21F1"} {
		if err := run(filepath.Join(dir, "public.json"), "", write("bad.txt", bad), out, lists); err == nil {
			t.Errorf("should refuse the picks %q", bad)
		}
	}
	if err := run(filepath.Join(dir, "public.json"), "", "", out, []string{picks}); err == nil {
		t.Error("should refuse a file that ddb2cat didn't make")
	}
}

func TestKnown(t *testing.T) {
	dir := t.TempDir()
	path := func(name string) string { return filepath.Join(dir, name) }
	const known = `{"version": 1, "requests": [{"header": "7D9", "command": "21F0", "tier": "quick", "status": "tried", "source": "tried on the toaster",
		"signals": [{"key": "bread", "name": "Bread", "unit": "", "bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0}]}]}`
	for name, text := range map[string]string{"public.json": public, "a.txt": toaster, "known.json": known} {
		if err := os.WriteFile(path(name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := run(path("public.json"), path("known.json"), "", path("out.json"), []string{path("a.txt")}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path("out.json"))
	if err != nil {
		t.Fatal(err)
	}
	if text := string(data); strings.Count(text, `"21F0"`) != 3 || strings.Contains(text, "Bread level") || !strings.Contains(text, `"bit_length": 8`) {
		t.Errorf("the known one should be there once, whole, and first: %s", text[:400])
	}
	if text, err := exec.Command("go", "run", "../validate", path("out.json")).CombinedOutput(); err != nil {
		t.Errorf("%v: %s", err, text)
	}
}

func TestPersonal(t *testing.T) {
	for name, want := range map[string]bool{
		"VIN": true, "Current VIN Status": true, "Serial Number 1": true, "Calibration ID": true, "Immobiliser Code": true, "LidID3": true,
		"Key Codes": true, "Transmitter 1": true, "Keep idle": false, "Monkey idol": false, "Driving": false, "Trouble codes": false,
	} {
		if e := (&entry{parameters: []parameter{{name: name}}}); e.isPersonal() != want {
			t.Errorf("%s: personal is %v", name, !want)
		}
	}
}
