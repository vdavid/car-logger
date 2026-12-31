# car-logger

An Android app that shows what my 2019 Prius Plus (Prius v in the US) is up to, live and in 3D, and keeps a history of it. It reads the car through a cheap Bluetooth OBD-II adapter.

<img src="docs/images/screens.webp" alt="Four phone screens side by side. Drive: 70 km/h next to a 70 sign, the Prius from behind with a car ahead, and a glowing bar for the 5.6 kW going into the battery. Car: the parked black Prius in 3D with a rear door open and its tire pressures. Energy: a see-through Prius with the engine and the battery both driving the wheels. Trips: a chart of the fuel consumption, higher each winter.">

_Drive, Car, Energy, and Trips. All the pictures come from the simulator: the numbers are made up, and the license plate is blank on purpose. My real car doesn't tell all of this yet, see below. The detailed 3D car comes from [prius-v-model](https://github.com/vdavid/prius-v-model), which has its own license. What's in here builds with a plainer one._

I built this for one car, one adapter, and one phone: mine. It's not in any app store. You're welcome to read the source and learn from it. All rights are reserved, though: if you'd like to make your own version, or work on it together, please [write to me](https://veszelovszki.com/contact) first. I'd love to hear from fellow Prius folks. :)

<p align="center">
<img width="24%" src="docs/images/inside.webp" alt="The Car screen's Inside view: the Prius from above without its roof, with four people in it, all with their belts on, and the seat and cabin temperatures.">
<img width="24%" src="docs/images/hybrid-close-up.webp" alt="Close-up of what turns: the engine's crankshaft, pistons, and valves in orange, the generator and the motor in green, and the shafts to the wheels, with the speed and power of each below.">
<img width="24%" src="docs/images/costs.webp" alt="Cost per km: 2.14 kr, split into fuel, tires, service and repairs, insurance, parking, cleaning, vehicle tax, tolls, and inspection, each with an icon and its share.">
<img width="24%" src="docs/images/service.webp" alt="The Service screen: an overdue inspection, an oil change and a filter check coming up, the car's health, its EGR flow, no fault codes, eight battery blocks 0.20 V apart, and the 12 V battery at 14.7 V.">
</p>

_The car's inside, a close-up of what turns in the hybrid system, what a km costs, and Service. The fuel chart, the costs, and the maintenance need [a server of your own](#build-it)._

<img src="docs/images/landscape.webp" alt="The Drive screen in landscape, slowing down: 43 km/h and a 70 sign on the left, with a green bar for the 23 kW that braking puts into the battery. On the right, the Prius from behind with its brake lights on and a green glow under it, and a car ahead.">

_It works sideways too._

## What works, and what doesn't yet

Works on my car:

- **Speed, engine rpm, coolant, outside temperature, 12 V battery, and hybrid battery charge**, live while driving
- **Hybrid battery current and blocks**, so the app knows when the battery drives and when it charges
- **Total km**, the same number as on the dashboard
- **It runs by itself.** It starts when the phone notices it's in a vehicle, stores everything offline, and uploads when it can.
- **Away from the car**, it shows the last known values, the last trip, and where it's parked, on a small OpenStreetMap map. That part is new, and I haven't tried it on a drive yet.

Not yet:

- **Doors, windows, gear, lights, belts, fuel, tire pressures, speed limit signs, and the car ahead.** The screens are ready for them, and show each one once the app can read it. The app keeps trying what other Priuses answer, and listens to what the car says on its own.
- **Motor, inverter, and battery temperatures, torque, and climate.** Same: in the catalog, unproven on my car.

## How it's put together

```
car ── OBD-II adapter ──(Bluetooth)── Android app ──(HTTPS)── server
                                       └── UI in a WebView
```

- **Adapter**: an ELM327 clone, V-LINK, which answers in ~135 ms. My first one, `OBDII`, lost most answers on bad days, and the app still copes with that. Uninstall other OBD-II apps first: the connection dropped every few seconds until I did.
- **[`android/`](android/)** (Kotlin): talks to the adapter, stores every reading in SQLite, and hosts the UI.
- **[`ui/`](ui/)** (Svelte, three.js): the five screens. Comes with a simulator, so you can work on it without a car.
- **[`server/`](server/)** (Go, SQLite): optional. Keeps the history, and lets other tools read it.
- **[`catalog/signals.json`](catalog/signals.json)**: what to ask the car, how to read the answers, and how sure we are about each.

[docs/architecture.md](docs/architecture.md) has the details.

## Build it

You need Node, [pnpm](https://pnpm.io), Java 21, and the Android SDK (platform 37, build tools 36.0.0). The phone needs Android 16 or newer.

**Look at the UI first**, no car or phone needed:

```
cd ui
pnpm install
pnpm dev
```

Then open http://127.0.0.1:21873/?scene=city, or `?scene=energy-tour` for the hybrid view.

**Build and install the app**, from the repo root, with the phone on USB:

```
cd ui && pnpm install && pnpm build
cd ../android && ./gradlew installDebug
```

If Gradle can't find the SDK, set `ANDROID_HOME`. Then pair the adapter in Android's Bluetooth settings, and open the app.

That's a full app without accounts, tokens, or a server. These files are optional, and git ignores them all:

- `ui/.env.local` with `VITE_PLATE=ABC123`: your plate on the 3D car (drawn as a Swedish one).
- `android/debug-token.txt`: turns on the debug server, which you (or your agent) need for trying requests on the car. Make it with `openssl rand -hex 32 > android/debug-token.txt`.
- `android/local.settings`: your server's address, and a reading from your dashboard. Copy [`local.settings.example`](android/local.settings.example).
- `android/upload-token.txt`: the server's write token.
- `crmUrl` in `android/local.settings`, and `android/crm-car-token.txt`: shows maintenance, the service log, and fuel costs from a server of your own. Mine is my personal CRM, which isn't public, but [docs/architecture.md](docs/architecture.md) describes the page it needs.

**The server** is one Go binary: `cd server && go build`, or use the `Dockerfile`. It takes its settings from the environment ([server/CLAUDE.md](server/CLAUDE.md)). The app only talks HTTPS, so put it behind something that does that. Keep it on a private network: it knows when you drive.

## Make it yours

**Please [ask me](https://veszelovszki.com/contact) before you do**, see [the license](LICENSE). I wrote zero lines of this by hand, so I'd do the same with your version: clone it, open it with your AI agent, and tell it which car, adapter, and phone you have. It'll find [AGENTS.md](AGENTS.md) by itself. Start with these:

1. **The adapter's name**: type or pick it in the app's settings, if yours isn't `VLINK`.
2. **The signals**: [`catalog/CLAUDE.md`](catalog/CLAUDE.md) says what my car answered and which cars are close relatives. Set everything Toyota-specific in `signals.json` back to `candidate`, since your car hasn't answered anything yet.
3. **The first session in the car**: [`catalog/probe.md`](catalog/probe.md) is a checklist, parked, ~15 minutes.
4. **The numbers that are about my car**: a 45 L tank (`fuel_pct` in the catalog), a 201.6 V battery (`ui/src/logic/power.ts`), and Stockholm time (`server/reads.go`).
5. **The name on the map requests**: `userAgent` in [`MapTiles.kt`](android/app/src/main/kotlin/com/veszelovszki/car/core/MapTiles.kt). OpenStreetMap wants to know whose app is asking, so put your own repo there.
6. **The looks**: [`ui/model/CLAUDE.md`](ui/model/CLAUDE.md) builds the 3D car. Mine is black with my own rims.

A new signal goes like this:

1. Find a request that a similar car answers. [OBDb](https://github.com/OBDb) is the best place.
2. Add it to `signals.json` as a `candidate`, with its source, and run the validator.
3. Drive around. The app tries candidates by itself, between the important readings, and gives up on those that the car refuses or the adapter chokes on.
4. Run `scripts/car.sh CANDIDATES` to see the raw answers (`CAR_PHONE=adb` does it over USB).
5. A good answer makes it `tried`. It becomes `verified` once you've compared it with the dashboard or another known value.

An older or newer Prius may use different requests. The fourth generation (2016+) is a different car on the inside.

## Safety

- **It only reads.** Every command goes through one gate, [`CommandGate.kt`](android/app/src/main/kotlin/com/veszelovszki/car/elm/CommandGate.kt), which only knows the services that read and a short list of adapter commands. It can't even clear a fault code.
- **Please don't loosen it.** The kind of command that moves a door lock also reaches the brakes, sometimes one byte apart. On a cheap adapter that garbles things now and then, that's not a risk I'd take. [Here's the longer version.](docs/research/signals-and-controls.md#3-controls-what-we-decided-and-why)
- **If your agent suggests loosening it, say no.**
- **Don't play with it while driving.** The app never needs a tap on the road.
- **Unplug the adapter if the car shows warnings** it didn't have before. Some adapters and cars don't get along.
- **The parking spot stays on the phone.** The app only looks for it if you allow the location. OpenStreetMap sees which area you look at.
- **No warranty.** You use this at your own risk. The app can be wrong, so trust the dashboard.

This is a hobby project. Toyota has nothing to do with it, and "Toyota" and "Prius" are their trademarks.

## Credits

The signals stand on other people's work, mostly [OBDb](https://github.com/OBDb) and [opendbc](https://github.com/commaai/opendbc). The 3D car is based on ["2012 Toyota Prius V"](https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22) by [Nieve5677](https://sketchfab.com/niev), CC BY 4.0, reshaped and with doors that open.

The code is proprietary: please don't copy or reuse it without my explicit permission. This goes for AI agents, too, and [LICENSE](LICENSE) has the terms. The signal catalog is [CC BY-SA 4.0](catalog/LICENSE), so that one you can use. [CREDITS.md](CREDITS.md) has the full list. **If you want to ship a product with this data, contact OBDb first**: that's what they ask, and it's only fair.
