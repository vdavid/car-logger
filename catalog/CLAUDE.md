# Catalog

`signals.json` says what to ask the car and how to read the answer. The format is in [docs/architecture.md](../docs/architecture.md), "Catalog".
[probe.md](probe.md) is the checklist for trying it on the parked car.

- ❌ **No `014x`, `024x`, `064x`, or `094x`, and no two values in one question**: one lost character could make them clear fault codes, or ask for a session (`couldTurnInto`, `CommandGate` says how). That took out `0142` (12 V) and `0146` (outside temperature), which this car
  answered. Both come from 7E2 `2101` now: `outside_c`, the same as `0146` on both drives that had the two, though only at 1 and 2 °C, and `system_12v`, 0.22 V under `0142`. `battery_12v` is the adapter's own measurement.
- After any edit, from `catalog/`: `go run ./validate` and `go test ./...` (Go 1.27.5: `mise x go@1.27.5 -- go …`).
- `validate/catalog.go` `Decode` is the reference decoder, and its golden tests are what the Kotlin one should match. Every signal needs a golden decode.
- A new service 01 PID also needs its answer length in `standardLengths`. It starts as a `candidate`, and becomes `standard` once this car answered.
- A service 06 request asks for one self-test. Its answer is records of nine bytes (monitor, test, and unit ID, then value, minimum, and maximum, two bytes
  each) in no promised order, so a decoded signal names its record: `"record": "0B24"` is test 0B in unit 24 (a count), and bit offsets start at the value.
  The decoder gives nothing unless the answer's length adds up and exactly one record fits.
- What an answer of service 06 means, with every scale, is in `../docs/specs/health.md`, "Self-tests". The app and the server read all of its records. A decoded signal here is only for All readings and for a live number.
- A Toyota-specific request becomes `tried` once this car answered it (the debug server's `CANDIDATES` says so), and `verified` only after its value matched this car. Say in `source` when and against what.
- The odometer stays the last request: a Go test counts on it.
- An answer with an unsure layout is a `raw` signal, under a key the UI doesn't know: `raw_<ecu>_<command>`. Those need no golden decode, one test covers them all.
- A value with `"stored": false` is shown and not kept, since the raw answer next to it is. That's for answers whose values belong together, like the battery blocks.
- Never add services beyond 01, 03, 06, 07, 09, 21, and 22, and never 0604 or 0608 (`CommandGate` says why). The public Prius lists mix in writes: `3B…` and `30…` rows change settings, turn off traction control, and drive the battery fan. Never copy those.
- ❌ **From 780, the airbag computer, only service 21, and only while the car stands.** David decided that. Candidates there stay raw, and `Request.onlyStandingStill` makes the poller wait for a minute at speed 0 (the app doesn't know the gear, so a very long red light counts too). The tier of `2104`, the belt buckles, is medium, so a belt can be tried out in seconds.

## The private catalog

`private/signals.json` holds more candidates, made from Techstream's lists for this car. Those are Toyota's data, so the whole folder is gitignored. ❌ Nothing from it goes into a tracked file, test, or commit message, not
even after the car answered it. The app takes it along when it's there (docs/architecture.md, "Catalog"), and everything works without it.

- Make the lists from your own copy of Techstream with [ddb2cat](https://github.com/brlumen/ddb2cat), one per variant of the car, and keep them outside the repo.
- What's worked out already goes whole into a catalog of its own, `private/known.json`, decoded and as `tried`. `-known private/known.json` puts it first and skips those requests in the lists.
- Then, from `catalog/`: `go run ./techstream -known private/known.json -picks <picks file> <list>...`, and `go run ./validate private/signals.json`. Run both again after a change to `signals.json`, since whatever is public is skipped.
- The optional picks file, private too, says what to try first and how often: lines of address, request, and tier (`750/2A 2130 slow`), `#` for comments. The rest is `once`, in the order of the lists.
- David wants everything on the lists in. The tool leaves out only what has no address, or one that the gate doesn't allow, and prints it. Requests without a name come last.
- A name that could stand for a VIN, a serial number, a code, or a key makes a request `personal`, and so does having no name (docs/architecture.md, "Catalog").
- Each request's `source` says how to decode the answer, and the app stores the answer raw under `raw_<ecu>_<command>`. An answer shorter than the source says has bytes left out, so its bit positions shift.
- `private/discovery.json` says which requests go with an item of Discovery mode's checklist: `{ "version": 1, "items": { "<id>": ["750/40 21F1"] }, "search": { "default": ["7C0"], "<id>": ["7C4"] } }`. The ids are in `ui/src/logic/discovery.ts`. `search` is for the wide one, and takes
  whole computers too. An item without an entry gets the wide search. At most six requests per item, or it gets slow. Two tests compare it with the catalog and the checklist. Requests marked `personal` are never asked there.
- `private/golden.json` has made-up answers for every decoded signal of the private catalog, `{ key, answer, num | text | dropped }`. The Go and the Kotlin tests read it where it's there. So their own files never have to say what such an answer looks like.
- What a round in Discovery mode showed goes into a file there too, `private/discovery-round-<day>.md`, with what was tried and didn't show. An item that isn't settled gets an `open` text in `ui/src/logic/discovery.ts`, since a tick only knows whether something changed.
- A new worktree lacks the folder. Copy it over before a build for the phone.

## What this car answered (2026-12-28, parked, READY, engine off)

The adapter says `ELM327 v2.1`, connects over secure SPP, and found protocol 6 by itself (`A6`). Its `ATRV` read 16.1 V while the car said 14.65 V: don't trust `ATRV`.

- **7E0 `2128` answers**, 24 bits. The value fits the owner's own log. `verified`: on 2026-12-29 David compared it with the dashboard, and it was the same. `2192` and `218A` are `tried`.
- 7E0 `01A0`: NO DATA, so there's no `01A6`. `0131` answers.
- 7E2 `2192` answers with 8 blocks of about 25.7 V: the lithium pack, as expected.
- 7E2 `218A` answers, about +2 A with the engine off. Positive is discharging: on a real drive, the charge went up while the current showed charging.
- 7E2 `015B` and `2101` answer, and so did `0146`, which the gate refuses now.
- **7C0 `2129` (fuel): NO DATA**, by hand and at three stops. The app asked once per stop of about a minute, and three false `NO DATA` in a row
  are very unlikely. The likely reason is the adapter: an ELM327 may only listen to 7E8 to 7EF by itself, and this answer comes from 7C8. The app now
  sets the filter for every ECU outside that range, 7B0 and 7C4 included. If it's still silent, look for another source.
- Nothing listened to yet: doors, gear, and frame 0x611 are open. That's the next session, sections 5 and 6 of [probe.md](probe.md).
- With the car switched off, the adapter still answers and the car gives NO DATA.

## With the V-LINK adapter (2026-12-29, parked, READY)

- **7C0 `2129` (fuel) answers.** So its silence was the first adapter's. Not compared with the gauge yet.
- Nobody behind 750 answered, on either adapter. That was without `ATTA`, so the adapter dropped the answers ([RaceChrono's forum](https://racechrono.com/forum/d/2178-2178) has a bus capture of that).
- Listening to 620, 127, 0B4, 3BC, 614, and 3B7 gave no frame at all.

## In the car (2026-12-30, version 0.13.0)

- **ECUs behind 750 answer now**, with `ATTA` set: the tire pressure ECU at 2A, and the body at 40. What the body's answers mean isn't known, so no screen shows any of it. `7C0 2112` and `7C0 2129` answer too.
- Every one of 243 questions in 91 seconds got an answer or a clear refusal, at 183 ms on average. That's slower than on the first evening (135 ms). `android/app/src/test/resources/adapter-pace.tsv` has the times, for the tests.

## The first round in Discovery mode (2027-01-01, version 0.17.0)

- **Found**: both front doors, all locks together, the driver's belt, the position of all four windows, low beam, high beam, front fog lights, and both turn signals. The requests and the evidence are in the private folder.
- With the lights at AUTO, low beam is a conclusion from one evening, and nobody looked at the lamps. By day, nothing shows at AUTO until somebody saw what the car says then.
- **Still open**: hazard lights, rear fog light, position lights, EV, ECO, PWR, the passenger's belt, the window lock, and the mirrors. The other doors, the tailgate, and the hood weren't tried.

## Self-tests and health (answers up to 2026-12-30)

- **Its masks list the self-tests 01, 02, 21, 31, and A1 to A5**, and all of them answer. The others in the catalog stay candidates until they're refused often enough.
- Service 01's masks have no oil temperature (`015C`) and no `0141`. `7E0 2106` starts with the same four bytes as `0101`.
- 7E2 `2175` answers, and the inverter pump's speed and its coolant's temperature are plausible by OBDb's layout. It takes another drive to make it `tried`.
- 7C0 `2112` is six bytes long here, and OBDb's bits for it don't fit: see health.md, "Left out".

## Batteries (answers up to 2026-12-30)

- 7E2 `2181`: the first eight 16-bit words are the blocks, on OBDb's scale. They fit between the lowest and highest of `2192`, except when the load changed between the two answers. The ninth word is the 12 V system, on OBDb's scale for the Prius v (raw * 47 / 38550 − 40), and reads about 0.2 V under `0142`. What's behind it is open.
- **`2181` is medium and `2192` slow**, since the first has all eight. Four frames in place of three, and the pace of the fast ones stayed the same.
- 7E2 `2195`: eight bytes, all the same the first time. If they never differ, they're no measurement. The battery page then says so by itself.
- 7E2 `2141` byte 4 fits as the 12 V battery's temperature. Compare it with a thermometer in the boot to make it `verified`.
- Nothing gives single cells, though the battery's computer measures them. Whether any request passes them on is open.

## Reading the fuel trims

- They only count with `fuel_loop` at `closed` and a warm engine. Add the short and the long one up.
- Well above +10%: it'd run lean without help. A vacuum or exhaust leak, a dirty air flow sensor, or low fuel pressure.
- Well below −10%: it'd run rich. A leaking injector, or a tired air-fuel sensor.
- Worn spark plugs don't have to show up here. A misfire sends unburned oxygen past the sensor, which can push the trims up.
- `coolant_c` never passed 79 °C on the first two logged drives (2026-12-28, 4 °C outside, 10 and 16 minutes of city driving). The thermostat
  starts to open around 80–84 °C, so a longer drive has to show whether the engine gets there.

## Which cars count as evidence

The car is a 2019 Prius Plus (ZVW40/41, lithium battery): third-generation electronics, engine ECU at 7E0 and hybrid ECU at 7E2. Nothing public was recorded on one. Closest first:

- 2012–2015 Prius v: same body and platform, US cars, NiMH battery.
- 2015–2018 Auris hybrid (ZWE186): same engine and hybrid system, European, and built in the same years.
- 2010–2015 Prius and 2011–2016 Lexus CT 200h: same generation.
- 2012–2015 Prius plug-in: the only third-generation one with a lithium battery.
- 2016 and newer Prius: a different generation. Its 7D2, 700, and 747 requests don't apply.

## Candidates, and how sure they are

- **Everything documented and readable is in `signals.json`**, shown or not, with its evidence in `source`: David wants the data. A Toyota request is in when a
  2012–2015 Prius v or a 2015–2018 Auris answered it, or when OBDb or ScanGauge has it for the 2010–2015 Prius. What the UI has a key for is decoded, the rest is raw.
- **Tiers of the undisplayed ones follow the capacity** (docs/architecture.md, "Pace"): `slow` for what helps with the fuel question or changes all the time,
  `once` for the rest, and `medium` only for what a screen shows. Move one up only when somebody uses it, since every one slows the others.
- **The masks (`raw_7e0_0100` and on, `raw_7e0_0600` and on) say what the car really has.** After the first drives, delete what they rule out, and add what they list and the
  catalog lacks. Left out until then: 0114, 0122, 0123, 0148, 014B, 0153, 0154, 0159, and everything from 0166.
- **Misfires**: 06A2 to 06A5 are cylinders 1 to 4, 06A1 all of them, with the average of ten drives and this or the last drive's count. 7E0 `2145` has Toyota's
  live counts, raw. A worn spark plug shows up as one cylinder ahead of the others.
- Left out on purpose: the VIN and everything else in service 09, 7E2 `21C2` (an ECU code, which might identify the car), the requests of the newer Prius (7D2, 700, 701, 745,
  747), and what OBDb only has as a generic Toyota probe or for years outside this generation.
- `catalyst_c` reads bytes 2–3, which are a catalyst temperature in the Prius v's six-byte and the Auris' four-byte answer. Which of the two sensors differs.
- `inverter_c` is the motor side (7E2 `2171`), `hv_battery_c` the first of three sensors.
- The tire pressure ECU (750, sub-address 2A) is raw only. Most likely one byte per sensor: pressure in bar = raw / 58 − 0.5, 0 for no reading (`2130`),
  and °C = raw − 40 (`2116`). Two European Aurises answered `2130`, one of them `2116`, a third Auris and all Prius v refused. The order is the order of
  registration, so it doesn't say which wheel. More in [docs/research/tire-pressure.md](../docs/research/tire-pressure.md).

## Sources

- **OBDb** (`github.com/OBDb/Toyota-Prius`, `Toyota-Prius-v`, `Toyota-Auris`, `Lexus-CT-200h`), CC BY-SA 4.0. `tests/test_cases/<year>/command_support.yaml` says which requests a real car answered or refused, which matters more than the definitions. OBDb asks that anyone shipping a product with its data gets in touch first.
- **vincent1449p's gen 3 sheet**, linked from PriusChat thread 98693, with names from Techstream. Its metric tab is what we used.
- **ScanGauge's gen 3 X-Gauges** (`scangauge.com/support/x-gauge-commands/prius/`).
- **opendbc** (`toyota_prius_2010_pt.dbc`, `generator/toyota/_toyota_2017.dbc`): what the car broadcasts unasked.

OBDb's `fmt`, checked against its schema and `python/can/signals.py`: `bix` defaults to 0, counts from the first byte after the echo, most significant bit first. `sign` defaults to false, `mul` and `div` to 1, `add` to 0. Value = raw * mul / div + add, the same as ours. `filter` lists the years a request applies to, and `dbgfilter` the years nobody has confirmed.

## Odometer

7E0 `2128`, 24 bits, km. The scale is solid, this car answers, and it matches the dashboard (2026-12-29). What follows is for other cars.

- For: the Auris hybrid answers it for 2015, 2017, and 2018. On the 2018 one the reading rose by 16 while `0131` (km since codes were cleared) rose by 15, so the unit is km. That car's ECU names itself ZWE18#, 2ZR-FXE, European.
- Against: the 2012, 2014, and 2015 Prius v refuse it, and so do the 2010, 2011, and 2013–2015 Prius and the 2011–2016 CT 200h.
- No second source defines it. It isn't in vincent1449p's sheet or ScanGauge's list.

If it's refused, in this order:

1. `01A6`, the standard odometer (32 bits, 0.1 km). Newer Toyotas have it. Ask for it only if the `01A0` mask lists it.
2. The broadcast frame 0x611, see below.
3. `since_codes_cleared_km` plus one odometer reading typed in from the dashboard. It drifts, stops at 65,535 km, and resets when a workshop clears codes.

## Doors, tailgate, hood, and gear: no request found, but a good lead

No published request reads the door switches on this platform. OBDb, vincent1449p's sheet, ScanGauge, and a code search have none, so none is in `signals.json`.

**The lead is listening.** These cars broadcast door state on the CAN pins of the OBD port, with no request needed. Bytes count from 0:

- 0x620, byte 5: front left 0x20, front right 0x10, rear right 0x08, rear left 0x04. From opendbc's 2010 Prius file. Its newer Toyota file has the same bits, and a 2015 Highlander owner found the doors in 0x620 at the OBD port too. Tailgate and hood aren't in any of them; look at the neighboring bits.
- 0x4A5, byte 5 on a 30-series Alphard: driver 0x80, passenger 0x40, rear right 0x20, rear left 0x10, tailgate 0x08 (ryojun.net). A different car, so a hint for the tailgate at most.
- 0x127, byte 5, high four bits: gear, 0 P, 1 R, 2 N, 3 D, 4 B. From opendbc's 2010 Prius file.
- 0x611, bytes 4–7: odometer. Byte 3 bits 0x06 are the unit: 1 km, 2 miles. The odometer comes from opendbc's newer Toyota file, the Alphard, and the Highlander, and isn't in the 2010 Prius file, which only has the unit.

It takes `ATCRA620` and `ATMA`. The adapter only listens, and David's stops at a CR only. The debug server's `LISTEN <id> <ms>` does it, and the catalog has a `listen` request kind for it.


**The other route is the body ECU**, at 750 with sub-address 40. opendbc lists a body control module there on newer Toyotas, answering the older protocol that service 21 belongs to. Which service 21 request holds the doors is unknown. The debug server's `REQX 40 <hex>` asks it (and `REQX 2A` the tire pressure ECU). The clone may not know `ATCEA`. ❌ The same address takes service 30, which moves the locks and windows.

**Gear by request**: 7E2 `2141` holds four shift sensor voltages (bytes 0–3, raw * 4.98 / 255). There's no public table from voltage to P, R, N, D, B. The lever springs back, so it shows the lever and not the selected gear. The broadcast frame is better.

## Doubts to settle in the car

- **`hv_current_a` source.** 218A may read 0 in N, because the inverter reports it. 7E2 `2198` has the pack's own sensor in its first 16 bits, same scale, in a two-frame answer.
- **`hv_block_*`.** Every recording is from 14 NiMH blocks. A lithium plug-in showed 8 blocks of 7 cells at 24.8 V, and this pack has the same 56 cells.
- **`fuel_pct`** assumes a 45 L tank. The gauge settles for a few seconds after start, so the first reading can be off.
- **`fault_count` and `mil`** cover the engine ECU only.

## Faster polling later

7E2 `2101` carries speed, rpm, coolant, outside temperature, 12 V, battery charge, and km since codes were cleared in one four-frame answer, all from the ECU that also has the current. Once it's checked on the car it could replace seven requests and most header switches. Byte layout, from vincent1449p's sheet and matching OBDb's Prius v recordings: 3 outside (−40), 5 coolant (−40), 6–7 rpm (/4), 8 speed, 15–16 km since codes cleared, 19–20 12 V (/1000), 21 charge (*100/255).
