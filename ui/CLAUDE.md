# The five screens

Svelte, TypeScript, three.js, built to `dist/` with relative URLs for the APK's WebView. The contract is [docs/architecture.md](../docs/architecture.md), "UI bridge". The 3D model has [its own docs](model/CLAUDE.md).

```
pnpm dev                  # http://127.0.0.1:21873/?scene=city, the simulator; &t=8 holds it still at 8 s, &screen=energy opens a screen
pnpm check && pnpm test && pnpm build && pnpm check-build
scripts/readme-images.sh  # the README's pictures, in docs/images
pnpm shots <dir> [shot]   # still screenshots, both ways up, with `pnpm dev` running; `real-driving@energy+tap`, `real-parked+software`
```

- `src/logic/`: all decisions, pure and tested: what's live (`reading.ts`), driving or parked (`mode.ts`), which screen opens by itself (`navigate.ts`), who drives and who charges (`energy.ts`), trips, troubles, fault names, words per phase (`screen.ts`), doors, formats.
- `src/live.svelte.ts`: the last state from the phone, run through `logic/`. Every screen reads it.
- `src/App.svelte`: header, navigation, and the one 3D car. `src/screens/`: one file per screen, one grid per orientation. `src/ui/`: small shared pieces.
- `src/icons.json`: the icons, only the ones in use, as path data. `scripts/icons.mjs` lists them with their libraries' pinned versions. **To add one**, add its name there and run `pnpm icons`, the only step that needs the network. `ui/Icon.svelte` draws it, and `logic/icons.ts` picks one for a cost, a maintenance item, a log entry, a group of readings, or a lamp.
- `src/logic/acknowledgements.ts`: whose work the app stands on, for the page in the settings, with the license texts from `src/licenses/`. **Anything new that ships in the app goes there and into [CREDITS.md](../CREDITS.md).**
- `src/notes.json`: what's new per version, newest first, for the Software page (`Software.svelte`). **A version bump needs notes there**, or `pnpm test` fails: two to five short bullets about what David notices, claiming only what works. He reviews them.
- `src/car/`: `scene.ts` (both looks of the car), `hybrid.ts` (the parts and flows inside the glass one), `CarView.svelte` (canvas, touch, names of the parts), `lamps.ts` (lit lamps, their haze, and the light on the floor), `people.ts` (figures and belts), `road.ts` (Drive's road and the car ahead), `places.ts` (where things are in the picture), `labels.ts` (where words fit). `src/sim/`: the scripted scenes, dev only, with made-up map tiles (`tiles.ts`) around a famous square: never a real place of David's. `energy-tour` plays every energy state, `energy-hovering` must not flicker. The `live-*` scenes (`living.ts`) show windows, lamps, belts, and wipers. **`drive`** (`drive.ts`) is a whole little drive of 210 s, from one parking spot to the next: lot, street, road with a car ahead, red light, and backing in. `&from=60` starts it later. For stills, `&t=0.2` holds blinking, wiping, and the belt at that second too, `&pose=cabin` opens the roof, and `&view=150,14` looks from there (degrees around and up). The `mode-*` scenes have the drive modes without a fuel counter, and the `fuel-*` ones (`fuel.ts`) have both; with `&t=` they and `drive` first play the 40 s before. The `crm-*` scenes have a made-up CRM (`crm.ts`), and all others have none. In them, Snooze and Undo work.

## Decisions

- **The app never says "I".** In texts it's "the app", or no subject at all. "We" is for the people who make it. (David, 2026-12-28)
- **What the car doesn't tell leaves no gap**: no dash, no empty tile. An old value dims (`--old`) and says its age, until `shownFor` runs out and it goes too. Only the speed gets a dash, on the road.
- **Only live values make claims**: power direction, driving mode, and doors ignore old ones. An old "closed" is unknown.
- **Values age by the page's own clock** too, so a silent app can't leave a frozen speed on screen.
- **A screen opens by itself, but never against a fresh choice** (`navigate.ts`). Setting off opens Drive, half a minute late if David just picked something, so the speed never takes a tap. Energy picked just before stays. Parking opens Car, unless he picked something since the car stopped.
- **One energy state feeds the words and the picture**, so they can't disagree. Two edges per threshold, and a new state counts from its second reading. Braking shows at once. Any of speed, rpm, and current missing or old means unknown, with nothing lit. What the state can't tell is in [hybrid-view.md](../docs/research/hybrid-view.md).
- **Colors mean one thing each**: amber is fuel, blue leaves the battery, green goes in, coral is trouble, and pale yellow (`--soon`) will need something before long. On Drive the light under the car has the same colors.
- **A trip's details, the cost per km, and All readings count as open for `settingsOpen`**, so Android's Back closes them. The Software page and the acknowledgements lie over the settings, so Back leads there first.
- **The fuel numbers' green, yellow, and red** (`logic/fuel.ts`, `--scale-*`) compare with the car's own history: its lowest tenth is all green, its median yellow, its highest tenth all red. The consumption chart has the same colors by height, and puts each value halfway between its two fuelings. The average has no color, since it'd always be yellow.
- **The cost per km opens into its parts** (`Costs.svelte`, `costs.ts`): the CRM's categories over the years' km, which is how the CRM gets the total too. What doesn't add up is said on the page, never spread over the parts. Insurance, tax, parking, tolls, and cleaning come as sums only, so they have no entries. Its bar goes from light to dark by size, in the rows' order: the other colors are taken.
- **SEK is written “kr”, and liters “l”.** (David, 2026-12-29)
- **What comes from the CRM is a copy** (`logic/crm.ts`): colored by its `tone`, "about" when it's an estimate, and with its age only after a day, or after an hour when the last try failed. Days left go on counting while it gets older. Without a connected CRM (`live.crm` is null), nothing hints at it.
- **Service has no headline.** David found "One thing to look at" odd, and the list says it by itself. (2026-12-29)
- **Road signs are the real Swedish ones** (`signArt.ts`): their proportions and colors never change, whatever the app wants to say. Over the limit, the whole sign grows a little.
- **The phone decides about the dots** (`live.attention`), so the icon and the app can't disagree. Never work one out here from `tone`.
- **On the road, the CRM's parts lose their buttons**: no Fuel switch, no unfolding.
- **Comments are plain text**: a Markdown link shows its label. Never `{@html}`.
- **Most of the living car's keys aren't confirmed on the car** (docs/architecture.md, "Screens and what they need"). The screens show them once they arrive. The `living-*`, `road-*`, and `live-*` scenes have them.
- **The living car** ([living-car.md](../docs/specs/living-car.md)): `logic/living.ts` turns the live signals into `LivingCar` (`live.life`), and `CarView` takes it as `state`. What isn't known is missing there and not drawn.
- **`living.ts` alone decides who sits where and whose belt nags.** The figures, Drive's warning, and Inside's line (`belts.ts`, words only) all follow it. The driver is there while the mode is driving, so also at a red light, the passenger by the seat's sensor, and anyone who's buckled in. A belt that's off in a seat not known to be taken never warns and isn't drawn.
- **Drive has two views** (`logic/road.ts`): close, for maneuvering, and the road view from higher up. Above 25 km/h it's the road, since David's parking lot is 20 and the street behind it 30. Below 12 for four seconds it's close again. An unknown speed changes nothing.
- **The road view shows only what the car sees now**: a lane line per side while its value is under three seconds old, and a plain gray car at its real distance, up to 80 m, for two. Without them it's a plain road. A crossed line brightens for a moment. **No color for closeness and no warning**: David decided against braking alerts. Nothing scrolls, since nothing there should pull the eye.
- **Between Car and Drive the camera swings around the car in one move** (`host` in `CarView`): the box slides from the old screen's place while the scene flies (`flight` in `camera.ts`), starting from the same size in pixels. It goes behind the numbers, which stand in their place from the first frame. Reduced motion skips it. From other screens the car fades in.
- **What repeats lives in `logic/rhythm.ts`**: turn signals, wipers, the belt reminder. Each says when it next looks different, so a blink costs about 12 frames a second and a finished reminder none. Reduced motion: lit, resting, and coral, all still.
- **The front wheels turn on Car only**, at a fifteenth of the steering wheel's angle. Positive is taken as left, which the car hasn't confirmed.
- **The cabin pose** cuts away everything above the window line but the seats. The third row only stands up there. App picks it for Car's Inside.
- **Drive's telltales** (`telltales.ts`) keep their row while any lamp is known, lit or not, so the speed doesn't jump with each turn signal. They're white, since the colors are taken, and coral for a parking brake on the move.
- **A road sign shows only once it was heard twice in a row** and is one that exists (`signs.ts`). Between two different limits there's none for a moment, since neither is sure. It looks like the real one, so its red isn't the app's. Over the limit by more than 5 km/h, it grows a little. The speed stays white, and nothing beeps. The `sign-*` scenes have them.
- **A window's position is said in quarters**, never in percent.
- **Words on the car**: the picture reports `Anchor[]` (`car/labels.ts`) through `CarView`'s `onplaces`, with each frame that moved the camera or a part. `text` is the place: `wheel-fl` …, `door-fl` …, `window-fl` …, `tailgate`, `hood`, on Inside `seat-driver` … instead, and on Energy the parts whose names show. All four wheels are always there, and of the others only those on the side the viewer sees. `Notes.svelte` draws what `logic/places.ts` makes of them. Without anchors, tire pressures and part temperatures are tiles under the picture. A wheel that the car hides gets its name and stands over the roof.
- **Every text on the picture gets its place from `fit()`** (`car/labels.ts`): near where it wants to be, inside the box, below the header, and never on another one. One without room is left out. `check-build` turns the car all the way round with everything open, both ways up, and measures it. A new kind of label goes through it too.
- **Energy's names carry live temperatures** (`notes`, from `logic/parts.ts`), and then show even while the part rests.
- **Inside** is offered only when the car tells something about its inside, never on the road, and Car always opens on Outside.
- **All readings** (`Readings.svelte`, `readings.ts`) leaves out what the car never told. Undecoded answers are only counted, and unfold.
- **On the road nothing asks for a tap**: the settings lose their buttons (the Software row only shows the version, and the acknowledgements' row goes) and keep their switches, and they close by themselves when the car sets off. Also, doors move without easing. A lost link keeps the driving screen for five minutes. What counts as parked is the next point.
- **A red light or parked** (`mode.ts`): P is parked at once, unless the car goes faster than 10 km/h, when the gear must be wrong. Standing for five seconds after reversing is parked too, since David backs into his spots. That takes forward driving before the R, so waiting while backing out of a spot isn't parking, and forward driving after it clears it (a three-point turn). In any other gear it's a red light for as long as it takes. Without a gear signal, 90 s decide.
- **Drive modes stand next to the status line** (`driveMode.ts`, `Modes.svelte`): only what's on, and never normal mode. EV goes together with ECO and PWR.
- **Consumption** (`consumption.ts`; why it's like this: [living-car.md](../docs/specs/living-car.md), "Drive modes and consumption"): the phone sends sums, and the page subtracts and divides. Without `fuel` in the state, nothing of it shows and the total km keep their size.
- **Compare a trip only with its like**: similar weather, the same kind of start, and at the same distance (`usualBy`). Tanks compare with the same season (`seasonScale`). A number without a fair comparison has no color.
- **No gamification**: no points, streaks, badges, or praise. Real numbers only. Braking's kWh never count as good.
- **"Now" is never zero**: with the engine off it says so, and below about 15 km/h it's liters per hour.
- **At a red light, `AtRest` takes the total's place at the same height**, so the 3D car doesn't change its size. Not with a warning.
- **Without the car, the Car screen is about where it is and how it was** (`Parked.svelte`, words in `logic/parked.ts`): the parking time, the map, the last values, the last drive. "Parked" takes the phone's `parked`; without it, it's "Last connected". On its side, the map takes the 3D car's place. Troubles that need David (`needsHim`) come first, and nothing else has a message there.
- **`live.last()` keeps a value forever, `live.get()` drops it** once it says nothing about now. `last` is for the screens that say its age next to it: Car without the car, and Service. Neither calls it live without the link.
- **The map asks for the tiles in sight and nothing more**, since the tile server forbids fetching ahead. Its credit stays visible on it. A missing tile gets another try every 30 s.
- **`connect()` is also the "Allow access" button**: the bridge has no call of its own for the permission.
- **Kilowatts** are current times the blocks' voltage, or the nominal 201.6 V until those arrive.

- **Icons come from libraries, never drawn by us and never emojis** (David, 2026-12-29). Tabler for everything general; Pictogrammers' Material Design Icons only for what Tabler lacks: dashboard symbols, and things only cars have. Road signs and the app's logo are their own.
- **One quiet icon per row at most**, 22 px, at the left of its first line (`.marked` in `app.css`), and 18 px in a tile's label. None next to big numbers. They're hidden from screen readers unless they say something the text doesn't, like the telltales.
- **In the cost breakdown, the icon has the shade of its part of the bar**, so it does the old swatch's job too.
- **An unknown kind gets a neutral icon**: a tool for maintenance and `service/`, three dots for the rest.
- **The acknowledgements' links open in the browser** through `openLink`. `Links.kt` has the list of what may open, and a test here compares it with the page, so a new link goes into both.

## Traps

- **The 3D car draws only on change**: whatever changes the picture must call `invalidate()`. The loops are Energy's flows, camera flights, the road's moves, and what's in `rhythm.ts`, at 30 frames a second at most, and `pnpm check-build` counts the frames.
- **One canvas moves between the screens** (`{@attach host}`), which keeps its WebGL context. A second `CarView` would be a second context.
- **The glass car needs its draw order**: parts, flows, the skin's depth, the skin. Without the depth pass, dozens of sheets add up to fog.
- **Hide a door's skin by material**: `visible = false` takes its children along.
- **Leaving frees the WebGL context**, after removing the `webglcontextlost` listener, or leaving counts as a loss. A lost canvas can't be reused, hence `{#key attempt}`.
- **A black car is drawn by its reflections**: change its looks in `createStudio`, not in the paint. The panels below the horizon are what lights its flanks.
- **Lamps are drawn over the lens, unlit ones not at all.** They skip tone mapping, so their colors are final. The haze has a depth test and sits 16 cm nearer than its lamp: without the test it shines through the hood, without the distance the lamp's own housing cuts it.
- **Cutting the roof off uses clipping planes on the painted materials**, which rebuilds their shaders once when it starts and once when it ends. `interior` stays whole, so what has to go belongs to `lining`.
- **No light source may come or go at runtime**: three.js rebuilds every material for it. The cabin light is always there, at zero.
- **The CSP is in the built page only** (`vite.config.ts`), so check the build after adding anything that loads. The model's decoder needs `wasm-unsafe-eval`.
- **The plate's text is never in git.** `src/car/plate.ts` draws it from `VITE_PLATE` in the gitignored `ui/.env.local`, which each worktree needs its own copy of. Without it, `pnpm build` warns and the plates are blank. The dev server draws it only with `&plate` in the URL, so `pnpm shots` stays blank. `dist/` and the APK do hold it.
- **CC BY needs the 3D car's credit in the app.** It's in the acknowledgements, and a test compares it with the model file. `check-build` looks for it too.
