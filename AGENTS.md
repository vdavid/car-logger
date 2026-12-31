# car-logger

Reads David's 2019 Toyota Prius Plus through a Bluetooth OBD-II adapter, shows it live on his phone in a Tesla-like UI, and
keeps the history on his NAS, where his other tools read it on demand. The source is public so other Prius owners can reuse it; the app isn't published.

- `android/`: the phone app (Kotlin). Owns the adapter, the polling, the offline store, and the upload. Hosts the UI in a WebView.
- `ui/`: the UI (Svelte, TypeScript, three.js), built to static files that ship inside the APK. No network of its own.
- `server/`: the Go backend with SQLite, on the NAS. Takes uploads, answers reads.
- `scripts/car.sh`: asks the running app things, for trying requests on the real car.
- `catalog/signals.json`: every signal: how to ask for it, how to decode it, and whether it's verified on this car.
- [docs/specs/living-car.md](docs/specs/living-car.md): the design for showing every sensor on the 3D model, and the screens around it.
- [docs/specs/guides.md](docs/specs/guides.md): the step-by-step guides for maintenance: their format, their sources, and how the screen should work.
- [docs/specs/fuel-counter.md](docs/specs/fuel-counter.md): how the phone counts what the engine burns, and how good that is.
- [docs/specs/battery-history.md](docs/specs/battery-history.md): the pages about the hybrid battery, the fault codes, and the 12 V battery: what the car can tell, what it can't, and where the history comes from.
- [docs/specs/health.md](docs/specs/health.md): the Health page: what it judges by, where each limit comes from, and the car's own self-tests.
- [docs/architecture.md](docs/architecture.md): the contracts between the pieces. **Read it before changing any of them.**

## Rules

- **Nothing from Techstream's data goes into this repo**: no request, name, bit position, or hint that we only know from there, also not in docs, tests, or commit messages, and not after it worked on the car either. David wants to publish only what's clearly legal. Public sources (OBDb, opendbc) and what we find by listening to the car are fine. The app gets the rest from a private, gitignored file. (David, 2026-12-29)
- **Working on a copy for another car?** Start with the README's "Make it yours". "This car" and "David's" in the docs are then about his car, and what it answered is a hint for yours.
- **One car, one adapter, one phone.** This is David's own tool: his 2019 Prius Plus, his V-LINK adapter, his Pixel. Hardcode what's
  true for them. No profiles, other cars, other adapters, or plug-in points. Settings hold only what David himself changes. The adapter's name is one, since he has had two.
- **The car is read-only.** Every command to the adapter passes the one safety gate in `android/`: OBD services 01, 02, 03, 06, 07, 09,
  0A, 21, and 22, plus an allowlist of AT commands. Service 04 clears fault codes and must never be reachable.
- **Reading is fine at any time**, parked or driving, for whatever passes the gate. What works comes first: a `candidate` never makes the speed late, or anything on the open screen,
  and one that upsets the adapter is left alone. Once this car has answered it well, it becomes `tried`. `verified` takes a comparison with a known value.
- **Nothing needs a tap while driving**, and the UI never asks for one.
- **Offline is the normal case.** Every sample is stored on the phone first. A sample leaves the phone's store only after the
  server confirmed it twice, an hour apart (docs/architecture.md says why).
- **Show unknown as unknown.** A value that never arrived, or is stale, never looks like a live one. An unknown door isn't a closed door.
- **Never in git**: the plate, the VIN, tokens, server addresses, signing keys, recorded logs, real places (coordinates, addresses, map tile numbers), photos that show the plate, or anything else personal. The repo is public. What belongs to one owner
  goes in a gitignored file: `android/local.settings`, the three token files next to it, and `ui/.env.local`.
- The 3D model is CC BY 4.0: its credit line stays reachable in the UI. [CREDITS.md](CREDITS.md) says what came from where. The code is proprietary ([LICENSE](LICENSE)): don't copy it into another project without David's explicit permission. `catalog/` and `docs/research/` are CC BY-SA 4.0. Never copy code or data
  from a project without checking its license there first.
- pnpm for JS, Go for scripts. Pin versions that are at least three days old.

## Decisions by David

- **Five screens**: Drive, Car, Energy, Trips, Service. Driving opens Drive, parking opens Car. (2026-12-28)
- **The app stays read-only**, unless a way turns up that surely controls only the intended thing. (2026-12-28)
- **Reading anything is OK, parked and driving**, and lots of data is welcome. (2026-12-28)
- The car has heated seats and the Toyota Safety Sense camera.
- **It looks and works Tesla-like where that makes sense** for a phone in a Prius. The see-through hybrid view stays: he loves it. (2026-12-28)
- **The app never says "I"**, only "the app" or no subject. (2026-12-28)
- **The source is public, the app isn't published.** The git history stays as it is. (2026-12-28)
- **Away from the car, the app shows where it's parked**, the last values, and the last trip. Maps come from OpenStreetMap, and only while someone looks at them: their policy forbids fetching ahead. (2026-12-28)
- **The phone may read all of the car's data on the NAS**, km and VIN included: it's his own data, on his own NAS and phone. Nothing there has to be hidden from the phone's key. The rule about git stays: this repo is public and holds no real recorded data. (2026-12-30)
- **No emergency braking alert**: the car warns sooner, and a phone would pull the eyes off the road. (2026-12-28)
- **Maintenance, the service log, fuelings, and costs live in PersonalCRM.** The app shows a read-only copy, kept for offline, and never edits them. No fueling entry in the app either. (2026-12-28)

## How we work

- David leads by what he sees in the app and in the car. He doesn't read the code. Agents build, and a lead agent designs, reviews, and merges.
- **One git worktree per piece of work**, merged to `main` after a review and green checks. Reading the diff matters most for `CommandGate`, `ElmSession`, `Store`, and `Uploader`: they can touch the car or lose readings.
- **Checks**: in `ui/`, `pnpm check && pnpm test && pnpm build && pnpm check-build`. Then in `android/`, `./gradlew --parallel testDebugUnitTest lintDebug assembleDebug`, since the APK takes `ui/dist`. `catalog/` and `server/` have Go tests.
- **A release** is a new `versionName` and `versionCode`, plus notes in `ui/src/notes.json`. Then it goes on David's phone right away, without asking. The way there is private (his infra repo, `phone/install-car-app.sh`).
- **The detailed 3D car stays in `prius-v-model`**, David's other repo. That one is public too, but all rights are reserved. ❌ None of it may get in here: no shape, no code, and no name of a part. The README's pictures of it are fine. Before a build for his phone, run `node scripts/car.mjs` in `ui/`, which puts it into the gitignored `ui/car/`. Without it, the app has the plain car, and all checks pass.
- **The APK holds private values**, so never attach one to a GitHub release. A build from a fresh worktree lacks them, and would switch his uploads off: copy the gitignored files over first, or build in the main clone.
- **Commit messages** say what got better and why. No AI attribution.
- **Texts that people read** (README, UI, notes) are drafts until David has seen them.
- **After a drive**, look at `scripts/car.sh "JOURNAL 2000"`, `CANDIDATES`, and `CAPTURE SUMMARY`, and `LOG` for what the adapter works best with, and write what the car answered into `catalog/CLAUDE.md`.
- **Before pushing, remember that everyone can read it.** No real places, plates, addresses, or recorded data, not even in tests and screenshots.
