# Android app

The core: reads the car, stores every sample, uploads, and hosts the UI. Contracts are in [docs/architecture.md](../docs/architecture.md).

- Build and test from `android/`: `./gradlew testDebugUnitTest assembleDebug lintDebug` (Java 21).
- Gitignored inputs, all optional: `debug-token.txt` (missing: no debug server), `local.settings` with the server's address and the odometer baseline (`local.settings.example` explains every line), `upload-token.txt` (without it or the address, uploads are off and the state says so), `crmUrl` in `local.settings` with `crm-car-token.txt` (without both, nothing mentions the CRM), `../catalog/private/signals.json` (missing: the app asks only what the public catalog has), `../catalog/private/discovery.json` (missing: Discovery mode always searches widely), `../ui/dist` (missing: the app shows `assets/plain`). Build the UI first.
- A new `versionName` needs notes at the top of `../ui/src/notes.json`, for the Software page. `pnpm test` in `ui/` fails without them.
- The debug keystore signs the installed app. Another key can't update it, and an uninstall loses unsent samples.
- Packages: `elm/` talks to the adapter, `core/` is catalog, decoder, poller, store, and upload, and the root is the Android shell. `core/` runs in tests on fake time.
- `core/SignalInfo.kt` tells the page what each signal is, and which group of All readings it belongs to. A new ECU needs a line there, or its signals land in “Other”.
- Talk to a running app with `scripts/car.sh` (over SSH to the phone, or `CAR_PHONE=adb` over USB): `STATUS`, `STATE` (the UI's JSON), `LOG`, `RAW`, `REQ`, `LISTEN`, `REQX <sub-address> <hex>` (an ECU behind 750 that the catalog has), `JOURNAL <n>` (all traffic, the poller's too, which `LOG` leaves out), `CAPTURES <n>` (the last captured frames), and `CAPTURE SUMMARY` (per ID: how many, how many different, and which bytes changed). `CANDIDATES` prints how every untried request did, with the last raw answer. `DISCOVERY` prints the last session in Discovery mode, `DISCOVERY SUMMARY` without the raw answers. `RECONNECT` does what the app's button does. `LAB` needs a parked car and up to two minutes (`LAB PARKED` takes your word for it while no speed came through on this connection at all, so only say it when it's true): it tries every way to talk to the adapter and everything that may wake it up, prints a table, and keeps the best. It answers only while the service runs. The text log is also in the settings, and behind a long press on the app's icon.

## Safety

- `CommandGate` sees every command. Loosening it is the owner's decision.
- **One lost or doubled character must never make a request that changes something** (`couldTurnInto`, and the same in `catalog/validate`). An ELM327 takes an odd last digit as a count of answers, so `0142` without its 1 clears fault codes, and `010D0C` without its first 0
  asks for a session. Spaces cover only the beginning. So several values in one question are out, and so is all of `014x` and `064x`.
- **Why mode 01 stops short of the range from 40 to 4F**: a mode 01 request is `01` and two digits. Lose the `1`, and `0` and the first of those digits stand together as the service: with a 4 there, that's service 04, clear the fault codes. The last digit doesn't
  spoil it, since the adapter takes it for a count, and service 04 needs nothing more. No other first digit makes a service that acts on so little. It only takes one lost byte on the Bluetooth link, so “it never happened” is no answer.
  Look for the same value in a longer answer (`2101`), or measure it another way (`ATRV`).
- `ATMA` only works through `ElmSession.listen`, which ends the session if the adapter doesn't confirm it stopped.
- Filters (`ATCF`, `ATCM`, `ATCRA`) have three digits that no harmful service can come out of if characters get lost: `Filter.isSafe`, in the gate too. `ATCF040` could have become service 04. An ID like 127 or 2E6 is heard through a wider filter, and `LISTEN` drops what else came.
- `ATTA` only works through `ElmSession.requestBehind750` too, with the sub-address it asks, and goes back to F1. Without it an ELM327 drops the answers from there, since it waits for ones that start with F1. An adapter that says `?` to `ATTAF1` is asked without.
- `ATCEA` only works through `ElmSession.requestBehind750`, with 2A or 40 to FF, and only for what the catalog has. It sends `21xx`, or to 2A and 40 also `22xxxx`. `CommandGate` says why anything else
  could clear fault codes. Header 750 without a sub-address is refused everywhere, for the same reason.
- A prompt after an empty line ends a reply. Any other does so only if 700 ms of silence follow, so an adapter without line ends works, slowly.
- When something comes after a prompt, or in place of a reply, `ElmSession.settle` waits for silence and sends `ATAR` until only its `OK` comes. If it never does, the session ends. Late answers that `LateAnswers` can place don't need that.
- Twelve spaces go ahead of everything, settings too, once the adapter showed at the start that it takes them (`ElmSession.resync` says why). If it doesn't, it's four ahead of hex requests, and none ahead of settings. If twelve hang it, a reset gets it back and it keeps its connection. An adapter that can't take four either, or hung on them twice (`AdapterQuirks`), gets only what's harmless without its first characters: speed, rpm, and little else. The log says so.
- 780, the airbag computer, gets asked only while the car is parked, over the debug server too, and so does 7DF with service 21 or 22, since that reaches everyone. `Poller` sets `ElmSession.isParked`: every speed was 0 for a minute, and the last one was asked for at most three seconds ago.
- Whatever a request needs (spaces, a parked car, a way to talk that allows it) is checked before the lock and again inside: `LAB` may hold it for two minutes and change all of that.
- An ECU outside 7E0–7E7 needs `ElmSession.requestFiltered`: by itself, an ELM327 may only hear 7E8–7EF. `REQ` doesn't set the filter, which makes it good for comparing.
- Personal answers go to the store and nowhere else: `ElmReply.shownLines` is what logs, books, exceptions, and the debug server get. `SHOW REQ …` prints them anyway. Personal is all of service 09, whatever of 21 and 22 the catalog
  doesn't list as harmless, and any reply after such a one until a clean answer from the car comes, since it could be a late rest. Of any other reply, only the command's own answer is shown, so a flood looks like a row of hidden lines.
- `RAW` hex goes to the last `RAW ATSH` header, or 7DF. Any other `RAW AT` setup keeps the poller to the speed alone for a minute, then the adapter gets reset.

## Candidates, fault codes, and trips

- **What the app learned belongs to one adapter and one way to ask** (`Car.met`, by its address, which stays on the phone and out of the log, and by `ASKING`: raise that when a new way may turn silence into answers). With another one, silence and trouble are forgotten and `Tuner` starts over. Answers and refusals stay, since those are the car's.
- `Splits` tells apart what a code leaves open, once a second signal has proved itself on the road. While the car stands, `Poller.settle` asks that one right after the first, since only an answer from after it counts. docs/architecture.md, `split`. The proof is in `splits.json`, and changes in the catalog start it over.
- `Candidates` remembers every `candidate` across restarts. Two refusals end it. Silence takes six tries over three days, and then it's asked once a week. One that hangs the adapter, drops the connection, or costs the speed rests for the day, and for good after three such days. It keys by the request's name, so a changed request starts over.
- **The order and the shares of the time** are in docs/architecture.md, "Pace". `ReplayTest` guards what the screens show, with the times of a real record, and `PaceTest` the rest. `Share` is a budget: asking empties it, the clock fills it up.
- `Poller.room` is how long the adapter may be busy before something on the screen gets too old. Everything that isn't on it has to fit in there, so a new kind of work needs a cost it can check.
- `ElmSession.requestBehind750` and `requestFiltered` take up to eight questions for one setup. The next one goes out only after an answer from the very ECU that was asked, and the teardown always follows. Between two sub-addresses the old one is taken back first,
  so header 750 with `ATCEA` on is never without its own flow control. In a batch, what's known to answer goes ahead, since silence ends it.
- When the adapter had to be brought back in step, or restarted by itself, its filter and header may be gone (`upsets`). A question whose setup is from before that doesn't go out: `withSetup` sets it up once more, and a batch ends.
- A request that brings no value four times in a row, while the speed answers, is failing (`isFailing`): nothing keeps time free for it, and its silence says nothing about the adapter.
- **Self-tests** (`Request.isSelfTest`, unless they're candidates) are neither everyday ones nor candidates: `Poller.selfTests` go out in the candidates' share, first in line there, and only on a warm engine. Their silence tells `Tuner` nothing.
- `Request.isOnlyWatched` (`only_watched` in the catalog) is asked only while the page shows it. In the background, a few such requests were enough to keep the candidates waiting for minutes on an adapter that loses answers (`PaceTest`).
- `Steady` (one per process, in `Car`) is between the poller and the screen: the store gets the readings as they came, and the screen and `last_values` the steady ones.
- After a silent candidate, the next one waits for an answer to something else. Three silent ones in a row count for nothing, since that may be the adapter.
- While an answer could be the last question's just as well (`maybeOf`), it still counts as heard for `room`. Otherwise only speed and rpm would go out by turns, and nothing would ever settle whose answer it is.
- When the speed goes missing, everything asked since the last good one is a suspect. If that's several, the connection goes on one by one until it shows which did it, so nobody gets blamed for another.
- Only non-candidates get a last look when the car stops. There are hundreds of `once` candidates, and the car may be off soon.
- `ElmSession.request` skips `ATSH` when the last answer proved that the header is still set, if the way to talk allows it. `Tuner` tries that (`LEAN`) once an adapter answered 99% of 200 questions, and goes back for good if it then misses more than ten in 200.
- `FaultCodes`: services 03 and 07 aren't in the catalog, since its signals can't express a list. Empty text only when the ECUs said "none". Silence gives no text, and a line in the log.
- `TripMeter` works on every reading, before the store skips unchanged ones. The row is saved with each sample, and every 10 s without one, so a crash costs that much. Trips never get deleted.
- **Fuel** (`Fuel.kt`, [docs/specs/fuel-counter.md](../docs/specs/fuel-counter.md)): `FuelMeter` turns the air flow into liters, and `FuelBook` has them per km of the odometer, for the tank and the check against the pump. What isn't known isn't counted, and the database never holds the pump's factor. Only live readings count: stored samples have too many holes.
- The battery's km count only while the air flow may be asked for (`PollerEvents.airFlow`) and answers. Alone, they'd look like driving for free.
- `Candidates.mayAsk` lets the air flow try again minutes after it disturbed the adapter, three times. Everything else rests for the day.
- While the engine runs, `Poller` asks for the air flow like an everyday medium request, and for the engine load a quarter as often to make room.
- Version 4 of the database added the trips' fuel and `fuel_by_km`. Its step runs ahead of `tripsFromSamples`, which saves trips the way they are now.
- Version 3 of the database added `last_values` and `parking`, filled from the samples and trips that were there. `StoreTest` has version 2 as it shipped.
- Version 2 built its first trips from the samples that hadn't been uploaded yet. The oldest of those may miss its beginning.

## Discovery mode

Temporary, and described in docs/architecture.md, "Discovery mode". `Discovery` has no thread of its own: `Poller.discovers` asks it what's next, and the page's calls come in between.

- **It only chooses questions.** They go out through `Poller.ask` like all others, so the gate, the candidates' books, and the parked rule for 780 stay as they are.
- `heard` takes when a question went out and when its answer came. In a batch, one goes out when the one before it is done. An answer that was asked for before the tap and came after it counts for neither side. `replied` counts the misses, so a question that never went out isn't one.
- A value that changes twice without a tap moves by itself, and its lower bits are left out of what changed. Once doesn't count: that's David being early, or a window that's still on its way.
- Never call `AppState.toJson` or anything that waits for its lock with `Discovery`'s lock held by the page: `toJson` takes the state first, and only then its own lock.
- `DiscoveryTest` prints how long the items take with an adapter that needs 350 ms an answer, with the private list too if it's there.

## History

- `HistoryCopy` keeps the server's `/v1/history` for offline, and adds what the server doesn't have yet: every sample above its `through`, summed up by `DriveHistory`. **The same rules are in the server's `history.go`**: change both and `catalog/history-golden.json` together.
- It's fetched after the uploads that follow a drive, and when one of the pages opens, but only if something was uploaded since. A 404 or 403 means an older server.
- **`battery_12v` is the adapter's voltmeter (`ATRV`) since 0.14.0**, about once a minute while the car answers, every five seconds while Service shows it, and only in time that nothing on the screen needs (`Poller.measureLive`), from an adapter that lost nothing in the last minute. It's no sign of life from the car, so it neither starts nor prolongs a trip (`Store.measured`), nor makes the page say “Connected”. Until then it was the car's own number. The sample `battery_12v_source` marks each session of the new kind. The V-LINK read about a volt less than the car (13.6 against 14.6 V, 2026-12-30), so
  whatever judges goes by `system_12v`, the car's own from `7E2 2101`. Three misses in a row right after it switch it off for the connection.
- `HealthCopy` keeps `/v1/health` the same way (`ServerCopy` has what the two share), and adds nothing but the self-tests, which `SelfTests` reads.
- `Store.adapterVolts` keeps the same voltmeter for the battery at rest, at most every five minutes, in `adapter_volts`: read once before the first question of a session, and while the car is silent. It never touches the trip.
- Version 5 of the database added `adapter_volts`. ❌ Each step in `openChecked` needs its own `if (db.version < n)`: the one for version 4 had none, and would have failed on every phone.
- `StickingTest` and one of `PaceTest`'s tests play an adapter whose luck depends on a seed, and any change in the catalog shuffles it. So they check rates over many seeds, against what 0.12.0 and 0.14.0 got in the very same tests. To compare again, copy the two test files into a worktree of the older version and read what they print.

## The parking spot

- `Parking` decides, `PhoneLocator` asks Android, and `Recorder` tells it about speeds, the odometer, and the end of a session. One row in the database keeps it.
- **Nobody announces the end of a drive**, so the location goes on in 30 s bursts whenever the car slows below 15 km/h after going faster, and once per standstill without a good fix. After the car is gone, up to a minute more. Never at speed.
- `radiusM` is honesty: a fix's accuracy, plus what the car drove since (a garage without GPS), plus what the phone may have walked since the last answer. The smallest one wins. Over 500 m there's no spot.
- **Only a car that stood still is parked.** One lost at speed leaves nothing. One lost at a red light counts, until the phone moves on faster than walking, or the car answers again and moves.
- Switching the car on without moving keeps the old spot and time. An odometer that gained more than we saw it drive drops the spot: someone drove without this phone.
- While the car stands, the row says so. If Android stops the process then, the next start takes the car's last answer as the parking time.
- **No `location` service type.** With "all the time" granted it isn't needed. Without that, Android refuses to start a service of that type from the background, so it could only do harm. "While using" covers only drives that end with the app open.
- Android ignores a request that has the background permission together with the others. So there are two steps, and the second opens a settings page. After two refusals it answers at once without showing anything; `MainActivity` tells by the time.
- **Coordinates and tile numbers never go into a log**, not even in an exception's text: `ActivityNotFoundException` and file errors quote them.
- `MapTiles` follows [the tile policy](https://operations.osmfoundation.org/policies/tiles/): no fetching ahead or in the background, our own User-Agent, the server's caching times. `useCaches = false` would send the `no-cache` it forbids. Tests never touch the real server.

## The CRM's copy

- `CrmCopy` fetches and keeps it. `MainActivity` asks for it when the app opens, `CrmJob` after a trip. Both use threads of their own, so the adapter and the uploads never wait.
- **Its content is private**: it goes to the page through `CrmCopy.page` and `receiveCrm`, and never into a log line. `CrmCopy.refuels` is the one part with another use: `AppState.toJson` has `fuel` made from it, only with `withSpot`, so never for the debug server. Nothing else goes into `AppState.toJson`, a log line, or an exception's text (JSON errors quote what they read).
- `Car.refreshCrm` fetches and then updates the dot. Calling `crm.refresh` alone would leave an old dot on the icon.
- `Maintenance` decides what's due and snoozed, without a clock or storage. `MaintenanceWatch` keeps the snoozes, the notification, and the alarm for the next snooze that ends.
- **A task's name goes into the notification, and into no log.**
- **Only the "Maintenance" channel may badge.** "Listening to the car" is on the channel `listening`, since the older `car` had a dot, and Android lets no app take that back from a channel that exists.
- `MaintenanceReceiver` posts the notification again after a reboot and an update, which lose it, and looks again when the clock was set.
- **The page gets the JSON written again, never the server's own text**: it goes in as a script, and Android's `JSONObject` accepts anything after the closing brace.
- "Never while driving" is `AppState.mayBeDriving`: the car answers, or did in the last five minutes. Setting off ends a running fetch. An app opened on the road for the first time that day can still start one before the adapter answers.
- `Links` opens an https link only when it stands in `CrmCopy.notes`, so the page can't make one up. The notes are private: no log names a link.
- `GuideTicks` keeps how far each maintenance guide is, as the page's own JSON. It understands nothing of it.
- A crash while writing leaves `crm.json.new` behind, which nobody reads. Don't write `crm.json` in place.

## Passive capture

`Capture` picks what to listen to. Standing: the body frames 0x600–0x63F every other time, 0x127 (gear), and a sweep over all other IDs below 700 (above are the answers to our own questions) that goes on where the last stop ended. Moving: road signs (0x488–0x48B) six times out of eight, lanes and collision warnings (0x410–0x413) once, and the last turn goes around the car ahead (0x2E6), body, gear, and the sweep. A listen costs the same either way. `Poller` runs it right after a good speed answer, parked or driving, so the speed stays fresh. `CaptureLog` keeps only changed bytes, at most 3 per ID and listen and 12 per minute, because of the counters.

- The sign frames most likely come once a second, so a 400 ms listen hears them 40% of the time. That's why they get so many turns: fewer, and a limit is old before it shows.
- `Broadcasts` decodes the signs, lanes, and the car ahead. They aren't `listen` requests in the catalog, since `Poller` would then listen for each one by itself.
- A full buffer splits the group in two. Any other trouble turns capture off until the service starts again, across reconnects too, or until David turns the switch on. A connection that went away by itself (`ElmSession.isLost`) is no trouble, and one that hung while listening is only after the second time in a row, since fading Bluetooth looks the same. But three connections in a row that end during or right after a listen do turn it off.
- A filter that stays on makes the car look silent. So three missed speeds right after a listen reset the adapter, and if that brings the speed back, capture goes off.

## Traps

- **David has a V-LINK since 2026-12-29.** It answers in 135 ms (one in ten over 176), says `NO DATA` after 240 ms, and none of 2,700 answers was missing on the first evening. The notes on “David's adapter” below are about the first one, an `OBDII` clone. What they led to stays, since it costs a good adapter nothing.
- `AdapterName` decides which paired device is the adapter, for the connector, both receivers, and the companion link. Names of paired devices are private: only the page gets them.

- **The adapter outlives the ignition.** With the car off it stays connected and says `NO DATA`. The poller then asks for the speed only, every 5 s, later 20 s, and after 10 minutes the service lets go and stops.
- **David's adapter lies now and then** (`DavidsAdapter` in the tests plays it): about 6% false `NO DATA`, a second prompt that comes late, and only a CR stops its listening (the space other ELM327s take does nothing). So a known request is asked twice, a bare
  prompt is never an answer, and the car counts as off only after 8 silent seconds.
- **And it goes deaf** (measured on the road on 2026-12-29, `Sticking` plays it): it says `NO DATA` to everything after its usual wait, and the seventh question or so gets all the answers at once, the oldest first. A reset doesn't help, and a
  protocol search fails for as long, at six seconds each. Going deaf followed 48% of the questions without `ATSH` ahead, 17% of those with it, and 76% of those after a pause and `ATI`. Why is unknown. So:
  - `ATSP6` is set directly, `ATI` never goes out by itself, and `ATSH` goes ahead of every request. `ATSP0` comes only after three minutes of silence, with `ATSP6` right after it.
  - `LateAnswers` gives a late answer to its question, if there's a single one it can belong to. `Poller.takeLate` stores it with the time of the question. An answer that an earlier identical question may still be waiting for gets that one's time, or is dropped after a second.
  - After a reset, a hang, an error, or on a new connection, of the next crowd of answers only the last one counts (`hasForgotten`): nobody knows any more who asked for the others, and an old speed once got a new question's time.
  - After two misses in a row the poller sends what `Tuner.cure` says (`ATCRA`/`ATAR`, `ATPC`, or `ATSP6`), and asks again. `Tuner` counts what helped.
  - `Tuner` also tries seven ways to talk to it, half a minute of asking each, unless the first one gets 90% in time. The result is in `adapter-tuning.json` and in the log. A much worse rate later starts it over.
  - One of them, `Talk.isBare`, sends every byte as version 0.2 did: no spaces, filters, sub-addresses, or cures, and `ATSP0` in the setup. Only requests that are harmless without spaces go out then, so it has to be four times better to stay.
  - On the evening of the same day it answered one question in a hundred, without floods, and none of the cures helped. Before that, `ATSP6` gave `CAN ERROR` for ten minutes, until the car was restarted. Nobody knows whether that's the same trouble.
    `ATST` does nothing on it: `NO DATA` comes after 100 ms, whatever is set.
  - `LAB` starts each way from a reset, the one of version 0.2 first, and decides nothing if the car answers nothing.
  - A candidate's silence counts only while known requests get answers, and a reset or a blame takes seven seconds without any speed.
- **A stuck adapter looks like a car that's off.** In READY it answered `ATRV`, and every request got `UNABLE TO CONNECT` or `CAN ERROR` until the car was restarted (twice on 2026-12-29). So `Poller.askVoltage` tells the two apart by the voltage, twice in a row, and then looks again every 30 s: `ATRV` may do the same harm as `ATI`, so until an adapter has proved that it still hears the car after it, it never goes out once the car answered in a session. **Since 0.13.0 it goes out once before the first question**, when the car may well be on. That's fine because nothing is waiting for an answer yet, and because `AdapterVoltage` has each adapter prove it once: if the car goes silent after it and a reset brings it back, or if the connection ends over it, that adapter is never sent `ATRV` again. One that proved itself and then hangs on it gets three tries, over all connections. Without it, a silent car just counts as “asking the car”. ⚠️ **No real adapter has done this yet, so watch the first real connection**: the log says “can measure the voltage and still hears the car”, or why it stopped asking. `CHARGING_V` allows for this adapter reading over a volt too high (15.7 to 16.1 V in READY).
- **One ladder for a silent car**, and it starts over once it answers: `Tuner`'s cures for two minutes, a protocol search after every three, and in place of every third search a reset, only if the car is on. By then a reset costs nothing. More often it did more harm than good. After an hour the service lets go.
- **Reconnect never makes a second connection**: `CarService.reconnect` sets `startOver`, then closes the socket, and the one worker begins again. `AdapterConnector.connect` notices a `close` and tries no further way.
- **A classic Bluetooth adapter never announces itself**, and Android has no passive way to notice one: "presence" for a classic device means someone connected to it. No Bluetooth audio in the car is paired with the phone either.
- **So `VehicleWatch` starts the search**, on Play services' "entered a vehicle" transition. A search that finds nothing silences it for 30 minutes, and it never extends a running one, or a train ride would keep the service alive. Refusing the permission costs only this.
- Reboots, updates, and force stops drop that registration (Android cancels a stopped app's PendingIntents), so every app start, `BOOT_COMPLETED`, and `MY_PACKAGE_REPLACED` registers again. The PendingIntent has to be mutable, and explicit.
- A new database starts with one real odometer reading as a baseline (`odometerBaselineKm` in `local.settings`), so a wrong first reading can't become the truth. Without that setting, the first reading passes unchecked.
- **Background start**: the companion association (one tap) plus `REQUEST_COMPANION_START_FOREGROUND_SERVICES_FROM_BACKGROUND` allows it at any time. An activity transition and `BOOT_COMPLETED` are exemptions of their own, and `connectedDevice` isn't among the types barred there.
- The service's own attempts raise `ACL_CONNECTED` as well. Counting them as a sign of the car would keep it trying forever.
- **The link's `detail` and the upload's `error` are for David**: plain words, no exception text. `LinkFailure.message` and `AppState.log` take the technical part.
- One-time questions wait 15 s after the app opens. Before that, "not live" could mean that the adapter is still connecting on the road.
- Polling needs the wake lock: with the screen off, sleeping threads stall while the CPU is suspended. The service always ends itself, and the lock with it.
- **Android deletes a damaged SQLite file by default.** `Store` replaces that handler, and sets the file aside.
- Seqs come from `AUTOINCREMENT`, and the device UUID lives in the same file, so they're lost together or not at all. Backups and phone-to-phone transfer are off for the same reason.
- `clock.mono()` is `elapsedRealtime`. `System.nanoTime` stops during sleep, and every interval would be wrong.
- Back is caught only while the settings, their Software page, a trip, or a maintenance task are open (`settingsOpen`). The page decides what it closes. It's released when the page dies, or Back would do nothing.
- `shouldInterceptRequest` must never return null: null means "load it from the network". It may block, so the map's tiles are fetched there.
- `onRenderProcessGone` must be handled, or a crashed page takes the service's process with it.
- Tests get the real tokens through BuildConfig, so the Gradle test tasks point HTTPS at a dead proxy. Use `FakeServer`.
