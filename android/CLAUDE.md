# Android app

The core: reads the car, stores every sample, uploads, and hosts the UI. Contracts are in [docs/architecture.md](../docs/architecture.md).

- Build and test from `android/`: `./gradlew testDebugUnitTest assembleDebug lintDebug` (Java 21).
- Gitignored inputs: `debug-token.txt` (required), `upload-token.txt` (missing: uploads are off and the state says so), `../ui/dist` (missing: the app shows `assets/plain`). Build the UI first.
- The debug keystore signs the installed app. Another key can't update it, and an uninstall loses unsent samples.
- Packages: `elm/` talks to the adapter, `core/` is catalog, decoder, poller, store, and upload, and the root is the Android shell. `core/` runs in tests on fake time.
- Talk to a running app with `scripts/car.sh`: `STATUS`, `STATE` (the UI's JSON), `LOG`, `RAW`, `REQ`, `LISTEN`. It answers only while the service runs. The text log is also behind a long press on the app's icon.

## Safety

- `CommandGate` sees every command. Loosening it is the owner's decision.
- `MotionRule` is asked by `ElmSession` right before hex goes out, under the lock, so the poller and the debug server can't disagree. Unknown or old speed counts as moving.
- `ATMA` only works through `ElmSession.listen`, which ends the session if the adapter doesn't confirm it stopped.
- `RAW` hex goes to the last `RAW ATSH` header, or 7DF. Any other `RAW AT` setup keeps the poller to the speed alone for a minute, then the adapter gets reset.

## Traps

- **The adapter outlives the ignition.** With the car off it stays connected and says `NO DATA`. The poller then asks for the speed only, every 5 s, later 20 s, and after 10 minutes the service lets go and stops.
- **A classic Bluetooth adapter never announces itself**, and Android has no passive way to notice one: "presence" for a classic device means someone connected to it. So `StartReceiver` starts when the audio receiver in the car (`Ugreen-70601`) connects: `ACL_CONNECTED` is one of the few broadcasts a closed app still gets. Exact names only, since the watch reconnects all day. The Prius's own hands-free isn't paired.
- A new database starts with one real odometer reading as a baseline (`BASELINE_KM`), so a wrong first reading can't become the truth.
- **Background start**: the companion association (one tap) plus `REQUEST_COMPANION_START_FOREGROUND_SERVICES_FROM_BACKGROUND` allows it at any time. `BOOT_COMPLETED` allows it too, and `connectedDevice` isn't among the types barred there.
- The service's own attempts raise `ACL_CONNECTED` as well. Counting them as a sign of the car would keep it trying forever.
- Polling needs the wake lock: with the screen off, sleeping threads stall while the CPU is suspended. The service always ends itself, and the lock with it.
- **Android deletes a damaged SQLite file by default.** `Store` replaces that handler, and sets the file aside.
- Seqs come from `AUTOINCREMENT`, and the device UUID lives in the same file, so they're lost together or not at all. Backups and phone-to-phone transfer are off for the same reason.
- `clock.mono()` is `elapsedRealtime`. `System.nanoTime` stops during sleep, and "parked for 10 seconds" would be wrong.
- `shouldInterceptRequest` must never return null: null means "load it from the network".
- `onRenderProcessGone` must be handled, or a crashed page takes the service's process with it.
- Tests get the real upload token through BuildConfig, so the Gradle test tasks point HTTPS at a dead proxy. Use `FakeServer`.
