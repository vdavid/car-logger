# car-logger

Reads David's 2019 Toyota Prius Plus through a Bluetooth OBD-II adapter, shows it live on his phone in a Tesla-like UI, and
keeps the history on the NAS, where PersonalCRM and others read it on demand.

- `android/`: the phone app (Kotlin). Owns the adapter, the polling, the offline store, and the upload. Hosts the UI in a WebView.
- `ui/`: the UI (Svelte, TypeScript, three.js), built to static files that ship inside the APK. No network of its own.
- `server/`: the Go backend with SQLite, on the NAS. Takes uploads, answers reads.
- `catalog/signals.json`: every signal: how to ask for it, how to decode it, and whether it's verified on this car.
- [docs/architecture.md](docs/architecture.md): the contracts between the pieces. **Read it before changing any of them.**

## Rules

- **One car, one adapter, one phone.** This is David's own tool: his 2019 Prius Plus, his adapter named `OBDII`, his Pixel. Hardcode what's
  true for them. No profiles, other cars, other adapters, or plug-in points. Settings hold only what David himself switches.
- **The car is read-only.** Every command to the adapter passes the one safety gate in `android/`: OBD services 01, 02, 03, 07, 09,
  0A, 21, and 22, plus an allowlist of AT commands. Service 04 clears fault codes and must never be reachable.
- **Reading is fine at any time**, parked or driving, for whatever passes the gate. What works comes first: a `candidate` never makes the speed late,
  and one that upsets the adapter is left alone. Once this car has answered it well, it becomes `tried`. `verified` takes a comparison with a known value.
- **Nothing needs a tap while driving**, and the UI never asks for one.
- **Offline is the normal case.** Every sample is stored on the phone first. A sample leaves the phone's store only after the
  server confirmed it twice, an hour apart (docs/architecture.md says why).
- **Show unknown as unknown.** A value that never arrived, or is stale, never looks like a live one. An unknown door isn't a closed door.
- **Never in git**: the plate, the VIN, tokens, signing keys, recorded logs. The repo is private, and the rule holds anyway.
- The 3D model is CC BY 4.0: its credit line stays reachable in the UI.
- pnpm for JS, Go for scripts. Pin versions that are at least three days old.

## Decisions by David

- **Five screens**: Drive, Car, Energy, Trips, Service. Driving opens Drive, parking opens Car. (2026-12-28)
- **The app stays read-only**, unless a way turns up that surely controls only the intended thing. (2026-12-28)
- **Reading anything is OK, parked and driving**, and lots of data is welcome. (2026-12-28)
- The car has heated seats and the Toyota Safety Sense camera.
