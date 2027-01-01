# Architecture

```
car ── V-LINK adapter ─(Bluetooth SPP)── android service ── phone's SQLite ──(HTTPS, private net)── server ── SQLite on the NAS
                                              │                                                    │
                                              └── state JSON ── UI in a WebView                    └── reads ── other tools
```

The Android foreground service is the core. It works with the screen off, with no UI open, and with no network.

## Catalog (`catalog/signals.json`)

`{ "version": 1, "requests": [ Request ] }`. One request can yield several signals.

- `Request`: `header` (`"7E0"`), `command` (`"2128"`), `tier`, `status`, `source` (where the definition came from), `signals`.
- `sub_address` (`"2A"` is tire pressure, `"40"` the body) picks an ECU behind header `750`, and is required there. It's 2A or from 40 up, and only `2A` and `40` take more than `21xx`. Every frame of the
  answer starts with it. The app and the validator both check it.
- A request with `listen` (`"620"`, a CAN ID) in place of `header` and `command` waits for a frame the car broadcasts by itself. The adapter
  sends nothing. Bit offsets count from the frame's first data byte.
- `tier`: `fast` (about 1 s), `quick` (2 s, for the gear), `medium` (10 s), `slow` (60 s), `once` (at connect, then every 5 minutes and just before a clean stop).
- `status`: `standard` (service 01, defined by SAE), `verified` (value compared with this car), `tried` (this car answered it, and the value is
  plausible but not compared), `candidate` (from another Prius or the standard, never answered here). All may run while driving, see "Pace". The phone
  remembers how each candidate did (android/CLAUDE.md).
- `Signal`: `key` (snake_case with its unit, `odometer_km`), `name`, `unit`, `bit_offset`, `bit_length`, `signed`, `mul`, `div`, `add`,
  optional `min`/`max` (outside them the sample is dropped and logged), optional `map` (raw number to text), optional `null_raw`.
- `"bits": [3, 8, 23]` stands in for `bit_offset` and `bit_length` when the bits of one value don't stand next to each other. The first one is the highest.
- `only_watched` (true) on a request: it's asked only while the open screen shows one of its signals, at the pace that the screen wants. That's for what takes long and nobody needs later. Not for candidates.
- A `Signal` with `"raw": true` has only `key` and `name` besides: the whole answer as hex text (`A5A3A6A700`), for one we can't surely read yet.
  Its values can stand next to it with `"stored": false`: the page gets them, and nobody keeps them twice.
  At most 500 bytes, and longer ones are dropped. They're stored and uploaded, and reach the page only while All readings is open.
- `record` (`"0B24"`) is for service 06, and required there: which of the answer's records to read, by test and unit ID. Bit offsets then count from the record's value.
- `split` is for a code that stands for two things: `{ "text": "A/B", "standing": "A", "otherwise": "B", "by": "<another signal>", "says": "<its text>" }`. A can only be true while the car stands, and
  then the other signal says that. Which signal tells may be a guess, so the app checks it (`Splits.kt`): never "standing" while the code says something else, over 20 looks above 20 km/h, and at least once when it
  could be true. Two contradictions end it for good, and the log says so. Until it's proved, and whenever the other signal has said nothing since the code was read, the reading stays `A/B`. Moving always means B.
- `personal` (true) on a request: the answer could identify the car or its keys. It's stored and uploaded like any other, and stays out of the text log, the journal, the candidates' books, and the debug server's output,
  unless someone asks with `SHOW` in front. The app treats service 09 and anything of 21 and 22 that isn't in the catalog the same way.
- **The private catalog**: `catalog/private/signals.json`, gitignored and optional, has the same format. Its candidates are raw, and what's worked out may be decoded. None is `fast`, and none listens. The build puts it into the APK, and the app
  adds its requests after the public ones. A request in both is taken from the public one. How to make it: catalog/CLAUDE.md.
- Bit offsets count from the first data byte after the service and PID echo. Big-endian. Value = raw * mul / div + add.

### Pace

The V-LINK answers about three questions a second in the car, at 183 ms each, and a setting takes 36 ms. A screen alone could use all of that, so the order decides (`Poller.next`):

1. **Speed**, whenever it's due, every second.
2. **What the open screen shows**, and the `fast` and `quick` ones. The page says what it shows and how old each may get (`showing`, "UI bridge"). What it doesn't show waits a bit longer: the current every 2 s, or 3 s while the car stands.
3. **Everything else that's known to work**, at its tier's pace. It may go ahead of 2 for a quarter of the time, a sixth while nobody looks, and always once it waited twice as long as it should.
4. **Candidates**, for a small share of the time: 10% on the road, 25% while the car stands, 16% while nobody looks. Only right after a good speed answer, and only while nothing from 1 to 3 is late. Two turns of three go to
   those that never answered, the least tried first, then what the open screen could show, then the `medium` ones. The third goes to the proven one that has waited the most of its intervals.

**The car's own self-tests** (service 06) that it's known to have go out in 4's time, though they're no candidates: only from 60 °C of coolant on, every ten minutes, or after three if the answer says that the test hasn't run yet.

3 and 4, and listening, go out only if everything in 1 and 2 can still be asked in time after it (`Poller.room`).

**Setup is what differs only.** Questions behind 750 go out together, up to eight, also to different sub-addresses: going to another one takes four settings, and a fresh start takes twelve. The same goes for ECUs that need a
filter, like 7B0. An adapter that loses nothing gets its header only for another ECU (`Tuner.LEAN`).

`ReplayTest` proves it with the times of a real record (`adapter-pace.tsv`: 243 questions, 747 settings, and 10 listens in 91 seconds of version 0.13.0, parked). How old a value is at any moment, as median and worst, in seconds:

- In the record itself: speed 0.5 and 1.4, rpm 4.5 and 22, current 3.6 and 21. The charge wasn't asked for at all.
- Now, on every screen: speed 0.6 and 1.9, and rpm, current, charge, gear, and what Service shows 1.2 and up to 4.1. 19 of 20 moments are under 2.5. Exceptions are what the page wants less often: temperatures (5 s, at worst 6), the lights, and on Car the cabin, the outside temperature, and the fuel (20 s), whole kilometers, the parking
  brake, and the steering wheel (10 s), and the coolant where it only matters for its warning (20 s).
- Energy's drivetrain asks for the torque of both motors every 3 s and the engine's every 5 s, all from the catalog, and leaves out the temperatures for that. The motors' own speeds only check the others, every 10 s.
- A standing car's gear may take two questions, and then the Car screen is no worse than that.
- **The Car screen wants more than the adapter can do** once the private catalog is there too, so the speed, the gear, and the charge go first. The doors and the locks are 2.6 s old at the median and up to 9, the turn signal the same, the lights 7.5 and 22, and the
  windows 12 and 30. Before the windows and the lights, the doors were 1.5 and 5. The speed (0.7 and 2.6), the gear (1.4 and 6), and the charge (1.5 and 6) are as they were. `ReplayTest` checks that where the private catalog is.
- On Drive, the turn signal is 2.1 and up to 5.7 s old, and the lights 7.6 and 19. They cost the others a tenth of a second. The windows aren't asked for there.
- A batch takes in another sub-address for the screen only up to 1.1 s in all, since the speed waits for the whole batch.

`PaceTest` measures the rest, while nobody looks. On a copy of the V-LINK, 912 candidates have had their first try after 41 minutes of driving, the speed goes out every 1.06 s, and rpm and current every 1.26 s. On a copy of David's first adapter, which
loses 6% of the answers, it's 47 minutes, 1.1 s for the speed, and 1.6 s for rpm and current. While the engine runs, the air flow (`7E0 0110`) goes out every 12 s or so, since the fuel counter needs it, and the engine load only every 40 s to make room.
When an adapter goes deaf, a late answer is stored with the time of its question (android/CLAUDE.md, "Traps"), so a value can arrive up to 30 s after its `ts`.

`odometer_km` is the one signal that must never be wrong: it can't go down, and it can't jump by more than 700 km in a day.
A reading that breaks either is kept as `odometer_km_rejected`.

## Sample

`{ "seq": 123, "ts": 1798473600123, "trip": "<uuid>", "key": "odometer_km", "num": 380123 }`

- `seq` rises by one per install and never repeats. `device` in the upload is a UUID made at install, since a reinstall starts `seq` over. `ts` is Unix milliseconds. Exactly one of `num` and `text`.
- A trip starts at the first answer from the car and ends after five minutes without one.
- The phone stores a value when it changes, and at least once a minute while it keeps arriving.
- `battery_12v` is measured at the OBD port by the adapter since 0.14.0, and was the car's own number before. `battery_12v_source` (`obd port`) is stored at the start of each session of the new kind. `system_12v` is the car's own.
- `adapter_v` is the one sample with a time of its own in it: `"<ts> <mV> <ms since the car answered, or -> <the car's own mV, or ->"`. The adapter measures the 12 V battery also while the car sleeps, and
  that's no answer of the car's, so it goes into the next trip's samples and starts or prolongs none.
- An hour of driving is about 12,500 samples (speed, rpm, and current are two thirds, raw answers one twentieth): 1.1 MB on the phone until the second upload,
  1.4 MB of JSON per upload before gzip, 0.9 MB on the server.

## Server API

Base: `https://car.example.com:18446`, or whatever `serverUrl` in `android/local.settings` says. HTTPS only. JSON, UTF-8, `Authorization: Bearer`. Two tokens: `write`, the phone's, can post samples and read `/v1/history`; `read`
can only read. The phone may read all of the car's data (AGENTS.md), and gets a route once one of its pages needs it: `/v1/history` and `/v1/health`. Otherwise each is refused on the other's routes.

- `POST /v1/samples` (write): `{ "device": "<install uuid>", "samples": [...] }`, at most 5,000 and 4 MB unpacked, gzip accepted. All or
  nothing, idempotent on `(device, seq)`. A 200 means every sample in that request is committed,
  but **the NAS can lose its last seconds in a crash** (its share runs with `sync=disabled`). So the phone sends each sample twice, the second
  time at least an hour after the first 200, and deletes exactly what the second 200 covered. Resending is free, since uploads are idempotent.
  The answer's `{ "acked_through", "stored", "duplicates" }` is for diagnosis; the phone never deletes by `acked_through`, because one gap
  would hold everything after it back.
  - 400 for an invalid sample and 409 for the same `(device, seq)` with different content both name the `seq`. The phone moves that one
    sample to a quarantine table, shows a count, and goes on. It never deletes it and never lets it block the rest.
  - Valid: `seq` from 1, lowercase UUIDs, `key` matching `[a-z0-9_]{1,64}`, `text` up to 1,000 characters. The phone checks this before storing.
  - Unknown fields are a 400, so a new upload field reaches the server before the app.
- `GET /v1/state` (read): the latest value of every signal: `{ "signals": { "<key>": { "num"|"text", "ts" } }, "last_seen": ts }`.
- `GET /v1/odometer` (read): `{ "km": 380123, "ts": ... }`, 404 when there's none.
- `GET /v1/odometer/days?from=YYYY-MM-DD&to=YYYY-MM-DD` (read): first and last reading per day, Europe/Stockholm.
- `GET /v1/trips?from&to` (read): start, end, first and last odometer.
- `GET /v1/samples?key&from&to&limit&after` (read): raw samples, paged.
- `GET /v1/history?device=<uuid>` (read or write): the batteries and the fault codes, one record per drive, oldest first: see "History".
- `GET /v1/health` (read or write): facts about the car's health, one record per drive, oldest first: see "Health".
- `GET /healthz`: no token, no data. This one is about the server.

### History

What the pages behind Service's battery and fault code rows are made of. Why it's like this: [battery-history.md](specs/battery-history.md). All numbers are whole: millivolts,
tenths of an ampere, tenths of a degree, milliohms, Unix milliseconds. `[sum, n]` is a sum and of how many.

```ts
interface History {
  through: number          // the highest seq the server has from `device`; the phone adds what it has above that
  drives: Drive[]          // one per trip, also those that told nothing
  adapter: [ts: number, mv: number, sinceCarMs: number | null, carMv: number | null][]   // the adapter's own voltmeter
}
interface Drive {
  id: string; from: number; to: number            // the trip's
  blocks?: {
    all: States; rest?: States; work?: States; charge?: States   // by the current: within 5 A, from 15 A out, from 15 A in
    spread: [sum: number, max: number]            // lowest to highest block, per answer
    last: Answer; answers?: Answer[]              // one a minute, and only for the newest 40 drives
  }
  ohm?: [ts: number, ...mohm: number[]]
  v12?: { n; sum; min; max; off?: [ts, mv][]; points?: [ts, mv][] }   // off: under 13.2 V, so nothing charged it; points: the newest 40 drives
  hybridC?: [sum, n]; batteryC?: [sum, n]; outsideC?: [sum, n]        // hybrid battery, 12 V battery, outside
  codes?: { from: number; to: number; codes: string }[]               // runs of the same answer
  cleared?: { first: [ts, km]; last: [ts, km]; drops?: [before: number, after: number, km: number][] }   // km since the codes were cleared
}
interface States { n: number; v: number[]; off: number[]; low: number[] }   // eight each: sums, sums of distances from the median, times it was the lowest
type Answer = [ts: number, deciAmps: number | null, percent: number | null, ...mv: number[]]
```

### Health

What Service's Health page is made of. Why, and what the limits are: [health.md](specs/health.md). Facts only, and the page judges. The server works them out from the stored samples and keeps them in memory, like the history. Anything may be missing.

```ts
interface CarHealth { drives: HealthDrive[] }     // one per trip, also those that told nothing
interface HealthDrive {
  id: string; from: number; to: number
  movingS: number; engineS: number                // seconds that the car moved and the engine ran, as far as anybody saw it
  outside?: Average                               // °C
  coolant?: { n; first; max; steady?; to60?; to80?; laterS; laterColdS; points? }  // steady: the highest it kept for two minutes; to60: seconds from the engine's start;
                                                  // laterS: seconds known from ten minutes on, laterColdS: of those, below 80 °C; points: [seconds, °C][], the newest 40 drives
  trim?: { n; short; long }                       // percent, in closed loop from 60 °C on
  lambda?: Average; idle?: { n; gs; rpm }         // idle: standing, engine warm and running
  blocks?: { rest?: Average; work?: Average; max } // mV from the lowest to the highest block
  milliohm?: number[]                             // eight, by the car
  v12?: { n; min; max; avg; start? }              // the car's own number; start: the lowest of the first two minutes
  heat?: { battery?; inverter?; mg1?; mg2?; inverterCoolant?; fan?; pump?: [answers, stoodStill] }  // the highest of each
  ready?: { ts; done: string[]; open: string[] }  // the car's own checks since the codes were cleared
  cleared?: [ts, km]; warmUps?: number
  misfires?: number[]                             // the highest running counts, by cylinder
  tests?: SelfTest[]                              // without those that only repeat the one before
}
interface Average { n: number; avg: number }
interface SelfTest { ts; monitor: string; test: string; scale: string; unit?; value; min?; max?; passed? }  // IDs in hex; no unit: a scale nobody here knows; no `passed`: it hasn't run
```

## UI bridge

The page is served from the APK (`https://appassets.androidplatform.net/`), with all other network requests blocked. `tiles/{z}/{x}/{y}.png` on that address
is the map: the native side answers it from its cache or from OpenStreetMap, only for zooms 14 to 16, at most two tiles from `parked.spot`, and only while the
app is on the screen. Otherwise it's a 404.

- Native to page: `window.car.receive(state)` with the whole state, at most five times a second. `window.car.back()`: Android's Back, sent only
  while something is open that it can close (`settingsOpen(true)`). It closes one step: the Software page leads to the settings, and those out.
  `window.car.receiveSignalInfo(info)`: once after `ready()`, see "All readings".
- Page to native: `window.CarNative.ready()`, `.connect()`, `.reconnect()` (from scratch, whatever is going on; a second tap changes nothing), `.disconnect()`, `.openBluetoothSettings()`, `.setKeepScreenOn(bool)` (right now, which
  the page decides from the state).
- From the settings: `.settingsOpen(bool)`, `.saveAdapterName(text)` (takes anything, `AdapterName.kt` makes a name of it; another adapter gets connected at once), `.saveSetting('keepScreenOn' | 'learnDoors' | 'iconDot', bool)` (kept on the phone, comes back in the state),
  `.sendNow()`, `.fixAutoStart()` (asks for the permission, or registers again), `.fixLocation()` (goes wherever `location`'s missing piece can be
  fixed), `.openLog()`.
- From Service: `.snooze(id)` and `.unsnooze(id)`, see "What's due". From the settings, `.fixIconDot()` asks for the notification permission, or opens the phone's
  notification settings.
- From the pages behind Service's battery and fault code rows: `.historyOpen(bool)`. While one is open, the phone sends `window.car.receiveHistory(history)`: at once with what it has,
  again when the server answered, and every 30 seconds. `history` is `{ fetchedAt?, problem?, drives, adapter }`, with the drives and the adapter as in "History", and what isn't uploaded yet added.
- From Service and its Health page: `.healthOpen(bool)`. When one opens, and when the app comes back to it, the phone sends `window.car.receiveHealth(health)`: at once with what it has, and again when the server
  answered. `health` is `{ fetchedAt?, problem?, drives, tests }`, with the drives as in "Health", and in `tests` the self-tests that are still on the phone, in the same format.
- From All readings: `.readingsOpen(bool)`. While it's open, the state has more in it, see "All readings".
- From every screen: `.showing(json)`, with every change: what's on it, and how many seconds old each value may get, `{ "speed_kmh": 3, "odometer_km": 10 }`. Empty while another page covers the numbers. The phone asks the car for those first, and forgets them on
  `ready()` and while the app isn't visible. `ui/src/logic/showing.ts` has the list, and `catalog/showing-golden.json` a copy that both sides' tests use: change them together.
- From the map: `.openDirections()` (walking, to `parked.spot`) and `.openMapCredit()`. The page passes no address, so it can't choose one.
- From the acknowledgements and the guides: `.openLink(address)`, in the browser. It opens only what's in the lists in `Links.kt`, which are exactly the acknowledgements' and the guides' sources' links, or an https link that stands, whole, in a `how_to` of the CRM's copy. The native side looks that up itself.
- From a guide: `.saveProgress(id, json)`, how far a maintenance item is, or empty to forget it. On the disk before it returns. It comes back once after `ready()` as `window.car.receiveProgress({ [id]: … })`. What's in it is the page's business: `ui/src/logic/progress.ts`.

```ts
interface CarState {
  now: number                       // ms, the phone's clock
  link: {
    phase: 'no-permission' | 'bluetooth-off' | 'not-paired' | 'connecting' | 'adapter-only' | 'car-silent' | 'live' | 'stopped'
    detail?: string                 // plain words for the user
    reconnecting?: true             // someone tapped Reconnect, and nothing came of it yet; `detail` says how far it is
    since: number
  }
  signals: Record<string, { num?: number; text?: string; ts: number; tier: 'fast' | 'quick' | 'medium' | 'slow' | 'once'; changed?: number }>
  upload: { pending: number; lastSuccess?: number; error?: string; sending?: boolean }
  trip?: { id: string; startedAt: number; startKm?: number }
  app: { version: string; built: string }   // built: YYYY-MM-DD
  settings: { keepScreenOn: boolean; learnDoors: boolean; iconDot: boolean; adapterName: string }
  pairedDevices?: string[]          // names of what's paired with the phone; only while the settings are open, and only for the page
  canShowDot?: boolean              // Android would show a dot on the app's icon; missing until it looked
  autoStart?: 'on' | 'off' | 'no-permission' // starts by itself in a vehicle; missing until Android answered
  learningPaused?: boolean          // listening went wrong, so it's off until the service starts again, or the switch is turned on again
  parked?: {                        // missing while the car answers, and when nobody knows (lost on the road)
    at: number
    spot?: { lat: number; lon: number; radiusM: number }  // the car is within radiusM of it; missing without a good location
  }
  fuel?: {                          // what the engine burned; missing until something was counted (docs/specs/fuel-counter.md)
    checked: boolean                // compared with the pump over two full tanks; until then the page says "estimated"
    trip?: { liters: number; km: number; ts: number }  // sums since the trip started; `ts` of the last addition
    tank?: { on: string; km: number; countedKm: number; liters: number }  // since the refuel on that day; the liters are for `countedKm`
  }
  discovery?: Discovery             // only while Discovery mode's page is open, and only for the page
  location?: 'on' | 'not-always' | 'not-precise' | 'no-permission' | 'off'  // may the app note the spot; missing until it looked
}
```

`adapter-only` means the adapter answers and the car doesn't (ignition off). `car-silent` is the same with a car that's on, by the adapter's voltage: the poller
asks for it after an unanswered speed, and every 30 s once it's clear (`Poller.askVoltage`). Until that's sure, it's `connecting`. A silent car that's on may be moving, so the page treats it like a lost link.
After an app start, `odometer_km` holds the last accepted reading from earlier runs, with its real `ts`, so it shows as old. So do the charge, the fuel, and what
Service checks (`LAST_VALUES` in `Store.kt`). No other signal does. Raw signals and `changed` are left out of the state, except while All readings is open.

**`fuel` is in the page's state only**, since the tank's day and km come from the CRM's copy.

**The parking spot never leaves the phone.** It's in the page's state only: the debug server's `STATE` has `parked` without it, and it's never a sample, a log line,
or a capture. Two things tell others roughly where it is, both because David looks: the map's tiles come from OpenStreetMap, and directions open in a map app.

### All readings

A page over Service with everything the car tells. Without the signal info, it isn't offered.

```ts
type SignalInfoMessage = Record<string, {   // by signal key
  name: string                      // the catalog's
  unit?: string
  group: 'Engine' | 'Hybrid system' | 'Battery' | 'Brakes and steering' | 'Climate' | 'Camera and radar' | 'Body and lights' | 'Dashboard' | 'Tires' | 'Other'
  request: string                   // '7E0 0105', '750/2A 2130', 'listen 620'
  raw?: boolean                     // a whole answer as hex, not understood yet
}>
```

- `SignalInfo.kt` makes it from whatever is in the `Catalog` object, plus what `Broadcasts.kt` decodes and `fault_codes`. It's also the one place that maps a request to a group: by the ECU's header,
  except for a few answers that are about something else.
- `readingsOpen(true)` adds the raw signals to the state, as `text`, and to each signal `changed`: when its value last changed, missing if nobody saw it
  change since the app started. A hundred raw answers five times a second would be too much for every screen. `ready()` resets it.

## Discovery mode

Temporary: it finds out in the parked car which value belongs to which switch, and goes away once that's done. While it's on, the poller asks only what the chosen item needs, plus the speed every two seconds.

- **The page** (`ui/src/Discovery.svelte`) has the checklist, in `ui/src/logic/discovery.ts`: items with an `id`, and steps to do. `CarNative.discovery(action, json)` is its one call: `open` and `close` the page (closing ends the mode), `start`, `stop`,
  `choose` (`{ id, title, steps, ms, wide }`), `now`, `skip`, `drop` (back to the list), `other` (`{ text }`, what really happened), and `reset` (the ticks). The state's `discovery` is described in `ui/src/bridge.ts`.
- **The phone** (`Discovery.kt`) decides everything about the car. A step begins once every request answered (`ready`), and `now` is David's tap: he acts within two seconds. It's over after at least `ms` and once every request answered twice, the last time to a question from
  the last second of `ms` or later. An earlier one could be older than what he did. A question that the adapter never sent, since it lost its setup, goes out again, and the step waits for it.
- **Which requests** go with an item is in `catalog/private/discovery.json`, gitignored (catalog/CLAUDE.md). An item without any, or one that David wants to look at more closely, gets the wide search: once around everything that a few computers ever answered.
- **It pauses** when the car may be moving, and the step begins again after that. It ends when David leaves the page or the app, when the car or the adapter stops answering, and after 20 minutes without a tap. Then, and during a pause, polling is as usual.
- **What it finds** is kept as it happens, with Unix milliseconds: marks, every raw answer, and a summary per step. All of it is in `discovery.jsonl` on the phone (`scripts/car.sh DISCOVERY`, and `SUMMARY` or `ALL` behind it), and goes to the server as samples: `discovery_mark` and
  `discovery_result` (JSON), and `discovery_answer` (`<ms when it was asked> <request> <hex>`, and its `ts` is when the answer came). They're stored even if nothing changed.

**To take it out**: `Discovery.kt`, `DiscoverySignal.kt`, `DiscoveryTest.kt`, `Discovery.svelte`, `discovery.ts` in `logic/` and `sim/`, and whatever the compilers then miss.

## The CRM's copy

Optional: maintenance, the service log, fuelings, and costs from the owner's CRM, read-only. It's on with both `crmUrl` in `android/local.settings` and the
token in `android/crm-car-token.txt`. Without them the page never hears of it, and shows nothing about it.

`GET <crmUrl>/api/v1/car/phone`, `Authorization: Bearer`, gzip welcome. The phone takes at most 1 MB unpacked. Unknown fields are ignored, and `?` marks what
may be missing. Days are `YYYY-MM-DD`, money is a number in the `currency` next to it.

- `generated_at` (RFC 3339, UTC), `odometer?`: `{ km, estimated, read_on }`.
- `maintenance`, in the order to show: `{ id, name, action?, state, tone, last?, next?, cost_estimate?, currency, where_done?, how_to? }`. `state` is `overdue`, `soon`, `ok`, `no_record`,
  or `off`. `tone` is `bad`, `warn`, or `calm`, and **colors come from it, never from `state`**. `last`: `{ on, km?, km_estimated? }`. `next`: `{ on?, on_estimated?, km?,
  days_left?, km_left? }`, negative once it's past. `on_estimated` means that the km run out first, and the day is a guess from them.
  `how_to` is the owner's own Markdown, `where_done` a word or two.
- `service`, newest first: `{ on, km?, km_estimated?, category, comment?, cost?, currency }`. `category` is `group/what`. `comment` is free text with line breaks and
  Markdown links, and may be missing from all of them.
- `fuelings`, newest first: `{ on, km?, km_estimated?, liters, price_per_liter?, total?, currency, consumption? }` (liters per 100 km).
- `summary`: `{ consumption?, per_km: [{ currency, total, fuel }], categories: [{ category, amount, currency }], years: [{ year, km?, liters, consumption?, costs:
  [{ currency, total, fuel }] }] }`. Years are oldest first.

The phone fetches it when the app gets opened and the copy is older than 15 minutes, and once after a trip, as soon as there's a network. Never while the car
answers or did in the last five minutes, and one try each time. Only a whole, well-formed answer replaces the last good one, which stays on the phone for offline.

Native to page: `window.car.receiveCrm(crm)` after `ready()` and whenever it changed:

```ts
interface Crm {
  fetchedAt?: number   // missing, like car, until the first good answer
  problem?: string     // plain words for why the last try failed
  car?: unknown        // the answer; ui/src/logic/crm.ts reads it, and checks every field
}
```

**It's private**: it's not in the debug server's answers, the text log, or an upload. Two things come of it elsewhere: the name of an overdue task, in the
phone's own notification, and `fuel.tank` and the check against the pump, in the page's state. The app never sends anything back.

### What's due

One rule decides about every dot, in `Maintenance.kt`: a task has one while its `tone` is `bad` and it isn't snoozed. The page only draws what it's told, by
`window.car.receiveAttention(attention)`, after `ready()`, before `receiveCrm`, and whenever it changes:

```ts
interface Attention {
  dots: string[]                    // tasks by `id`, or by `name` if they have none
  snoozed: Record<string, number>   // until when, ms
}
```

- **On the app's icon**: Android has no dot without a notification. So one quiet notification stands there while there's any dot, unless `iconDot` is off. A tap opens
  Service (`window.car.openService()`). Swiping it away snoozes all of them.
- **A snooze** lasts until the same time tomorrow, and only what's overdue or soon can have one. It's kept on the phone, since the phone's key can't write to the CRM.
  It ends early when the task isn't due any more or its `last.on` changed. More than 25 hours left means that the clock was wrong, and doesn't count.
- An old copy counts like a new one: nothing gets less due by waiting.

## Passive capture

While the car is on, parked or driving, the phone listens to the car's broadcasts for up to 400 ms about every three seconds: for road signs while it moves, and to
find the door and gear signals. If the first 60 listens hear nothing at all, it's every 30 seconds until something comes. Changed frames go to a file of their own (`captures.jsonl`, `{ "ts", "id", "data" }`), read over the debug server. As frames they never
reach the UI or the server.

A few get decoded too (`Broadcasts.kt`, layouts from opendbc), and become samples like any other, in the tier `slow`. **Nobody has seen them on this car yet**:

- 0x489: `speed_limit_kmh`, a number, or the text `none` or `unknown` (a sign that can't be read), which takes the last one down. `speed_limit_extra_kmh`, the same for a
  second limit, and `speed_limit_extra` (`none`, `rain`, `wet`, `other`), when that one counts.
- 0x48A: `road_sign` (`none`, `unknown`, `no overtaking`, `end of no overtaking`, `motorway`, and more).
- 0x412: `lane_left` and `lane_right` (`none`, `solid`, `faded`, `orange`), `lane_departure` (`none`, `warning`, `unavailable`, `warning with beeps`).
  In opendbc's own sender (`toyotacan.py`), `faded` is a line the camera doesn't see, and `orange` the one being crossed.
- 0x411: `collision_warning` (`on`, `off`). 0x2E6: `lead_m`, and `lead_kmh`, the speed of the car ahead compared to ours.

Drive shows a limit from 10 to 130 in tens, and no overtaking, once heard twice in a row, and for up to a minute after the last news. On a simulated copy of David's
adapter, signs are heard every 10 s on average (`BroadcastsTest`), so a new sign takes about 20 s to show. Drive's road view draws lanes and the car ahead,
but they get far fewer listens than the signs. Collision warnings are in All readings only: a phone is too late to warn (docs/research/signals-and-controls.md).

## The fuel level

It sloshes, and jumps by liters within seconds on the road. `Steady.kt` shows the median of the last five minutes for `fuel_l` and `fuel_pct`, in the state and as the last value for a parked car. Every reading is stored as it came. After two and a half
minutes without one, like at a refuel, it starts over.

## Signal keys the UI knows

`speed_kmh`, `rpm`, `coolant_c`, `fuel_trim_long_pct`, `outside_c`, `engine_load_pct`, `battery_12v`, `odometer_km`, `fuel_pct`, `gear` (`P R N D B`, or `P/N` from a source that may be unable to tell these two apart),
`hv_soc_pct`, `hv_current_a` (positive is discharging), `hv_block_min_v`, `hv_block_max_v`, `door_fl`, `door_fr`, `door_rl`, `door_rr`,
`tailgate`, `hood` (each `open` or `closed`), `mil` (`on` or `off`), `fault_count`. Any may be missing.

The doors and the gear most likely come from broadcast frames (catalog/CLAUDE.md). Until that's checked on the car, they stay unknown.
The battery page takes `hv_block_1_v` to `hv_block_8_v` and `hv_block_1_mohm` to `hv_block_8_mohm`, and the 12 V page `battery_12v_c`. They're shown and never stored: `raw_7e2_2181`,
`raw_7e2_2195`, and `raw_7e2_2141` have them.
The catalog also has `fuel_l`, `hv_block_count`, and `since_codes_cleared_km`.

## Screens and what they need

Five screens: Drive, Car, Energy, Trips, Service. Setting off opens Drive, parking opens Car. Everything on them works without its data: a screen
leaves out what the car doesn't tell.

More signal keys, all optional: `mg1_rpm`, `mg1_nm`, `mg2_rpm`, `mg2_nm` (generator and motor), `engine_nm`, `regen_nm`, `inverter_c`, `mg1_c`,
`mg2_c`, `hv_battery_c`, `hv_fan_level`, `catalyst_c`, `cabin_c`, `ac_fan_level`, `ac_w`, `parking_brake` (`on`, `off`), `steering_deg`.

Trips live on the phone too, since samples leave it. Native to page: `window.car.receiveTrips(trips)` after `ready()` and whenever a trip ends or
changes, newest first, at most 200:

```ts
interface TripSummary {
  id: string
  startedAt: number
  endedAt?: number            // missing while it's running
  startKm?: number
  endKm?: number
  maxKmh?: number
  movingMs: number            // time with speed above zero
  electricMs: number          // of that, with the engine at 0 rpm
  fuelL?: number              // the counted liters, and the km they're for
  fuelKm?: number
  drivenKm?: number           // the whole way by the same measure, whether the fuel was known or not
  marks?: [km: number, liters: number][]  // the counted liters at 1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200 km
  outsideC?: number           // at the start, like the coolant
  coolantStartC?: number
  warmKm?: number             // km until the coolant was at 60 °C
  regenKwh?: number           // into the battery, with the engine off and the car moving
  socStart?: number
  socEnd?: number
}
```

`fault_codes` is a text signal: the codes, comma-separated (`P0A80,P0420`), empty text for none. `fault_codes_pending` has those of them that the car isn't sure about yet.

More optional keys. This car tells the front doors, the windows, the locks, the driver's belt, `lights` (`off`, `low`, and `high`), `fog_front`, and `turn` (`left`, `right`, and `off`), and the rest isn't found yet. The 3D car shows most of them (`ui/src/logic/living.ts`), and only while they're live:

- `tire_fl_bar`, `tire_fr_bar`, `tire_rl_bar`, `tire_rr_bar`.
- `window_fl_pct`, `window_fr_pct`, `window_rl_pct`, `window_rr_pct`: 0 is closed, 100 is open. The words say the percentage.
- `locks`, `locks_more`: `locked`, `unlocked`. Two answers tell about different doors, so it's locked only if both say so.
- `turn` counts for 9 s, and `lights`, `fog_front`, and the windows for 45 s, whatever their tier (`reading.ts`): they're asked only while a screen shows them.
- `belt_driver`, `belt_passenger`, `belt_2l`, `belt_2c`, `belt_2r`, `belt_3l`, `belt_3r`: `on`, `off`. Left and right are the car's own.
- `seat_passenger`: `occupied`, `empty`. No other seat is known to have a sensor. A belt warns only for someone who's there: the passenger by this key, the driver
  while the page takes the car as driving, so at a red light too.
- `lights` (`off`, `position`, `low`, `high`), `fog_front`, `fog_rear`, `brake_lights`, `cabin_light` (`on`, `off`), `turn` (`off`, `left`, `right`, `hazard`).
  The page blinks by its own clock. The reverse light follows `gear`.
- `wiper_front`, `wiper_rear`: `on`, `off`.
- `lane_left`, `lane_right`: `solid` is seen, `orange` is being crossed, anything else, or older than three seconds, isn't drawn ("Passive capture"). `lead_m`: meters to the car ahead, shown only while it's under two seconds old
  and up to 80. Drive's road view draws them (`ui/src/logic/road.ts`).
- `steering_deg` turns the front wheels on Car, positive to the left.
- `set_c`, `seat_heat_fl_c`, `seat_heat_fr_c`.
- `drive_mode`: `eco`, `normal`, `power`. `ev_mode`: `on` or 1, `off` or 0. Both can be on together (`ui/src/logic/driveMode.ts`).

An open trip, the cost per km, and All readings also send `settingsOpen(true)`, so Android's Back closes them. The Software page sends nothing: the settings under it are still open.
