# Android app

The core: reads the car, stores every sample, uploads, and hosts the UI. Contracts are in [docs/architecture.md](../docs/architecture.md).

- Build and test from `android/`: `./gradlew testDebugUnitTest assembleDebug lintDebug` (Java 21).
- Gitignored inputs: `debug-token.txt` (required), `upload-token.txt` (missing: uploads are off and the state says so), `../ui/dist` (missing: the app shows `assets/plain`). Build the UI first.
- The debug keystore signs the installed app. Another key can't update it, and an uninstall loses unsent samples.
- Packages: `elm/` talks to the adapter, `core/` is catalog, decoder, poller, store, and upload, and the root is the Android shell. `core/` runs in tests on fake time.
- Talk to a running app with `scripts/car.sh`: `STATUS`, `STATE` (the UI's JSON), `LOG`, `RAW`, `REQ`, `LISTEN`, and `JOURNAL <n>` (all traffic, the poller's too, which `LOG` leaves out). It answers only while the service runs. The text log is also behind a long press on the app's icon.

## Safety

- `CommandGate` sees every command. Loosening it is the owner's decision.
- `MotionRule` is asked by `ElmSession` right before hex goes out, under the lock, so the poller and the debug server can't disagree. Unknown or old speed counts as moving.
- `ATMA` only works through `ElmSession.listen`, which ends the session if the adapter doesn't confirm it stopped.
- `RAW` hex goes to the last `RAW ATSH` header, or 7DF. Any other `RAW AT` setup keeps the poller to the speed alone for a minute, then the adapter gets reset.

## Traps

- **The adapter outlives the ignition.** With the car off it stays connected and says `NO DATA`. The poller then asks for the speed only, every 5 s, later 20 s, and after 10 minutes the service lets go and stops.
- **David's adapter lies now and then** (measured on the road, `DavidsAdapter` in the tests plays it): about 6% false `NO DATA`, a second prompt that comes late, and it ignores the space that should stop it. So a known request is asked twice, a bare prompt is never an answer, and the car counts as off only after 8 silent seconds. No timing setting helps.
- **A classic Bluetooth adapter never announces itself**, and Android has no passive way to notice one: "presence" for a classic device means someone connected to it. No Bluetooth audio in the car is paired with the phone either.
- **So `VehicleWatch` starts the search**, on Play services' "entered a vehicle" transition. A search that finds nothing silences it for 30 minutes, and it never extends a running one, or a train ride would keep the service alive. Refusing the permission costs only this.
- Reboots, updates, and force stops drop that registration (Android cancels a stopped app's PendingIntents), so every app start, `BOOT_COMPLETED`, and `MY_PACKAGE_REPLACED` registers again. The PendingIntent has to be mutable, and explicit.
- A new database starts with one real odometer reading as a baseline (`BASELINE_KM`), so a wrong first reading can't become the truth.
- **Background start**: the companion association (one tap) plus `REQUEST_COMPANION_START_FOREGROUND_SERVICES_FROM_BACKGROUND` allows it at any time. An activity transition and `BOOT_COMPLETED` are exemptions of their own, and `connectedDevice` isn't among the types barred there.
- The service's own attempts raise `ACL_CONNECTED` as well. Counting them as a sign of the car would keep it trying forever.
- **The link's `detail` and the upload's `error` are for David**: plain words, no exception text. `LinkFailure.message` and `AppState.log` take the technical part.
- One-time questions wait 15 s after the app opens. Before that, "not live" could mean that the adapter is still connecting on the road.
- Polling needs the wake lock: with the screen off, sleeping threads stall while the CPU is suspended. The service always ends itself, and the lock with it.
- **Android deletes a damaged SQLite file by default.** `Store` replaces that handler, and sets the file aside.
- Seqs come from `AUTOINCREMENT`, and the device UUID lives in the same file, so they're lost together or not at all. Backups and phone-to-phone transfer are off for the same reason.
- `clock.mono()` is `elapsedRealtime`. `System.nanoTime` stops during sleep, and "parked for 10 seconds" would be wrong.
- `shouldInterceptRequest` must never return null: null means "load it from the network".
- `onRenderProcessGone` must be handled, or a crashed page takes the service's process with it.
- Tests get the real upload token through BuildConfig, so the Gradle test tasks point HTTPS at a dead proxy. Use `FakeServer`.
