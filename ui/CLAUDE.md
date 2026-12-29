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
- `src/car/`: `scene.ts` (both looks of the car), `hybrid.ts` (the parts and flows inside the glass one), `CarView.svelte` (canvas, touch, names of the parts). `src/sim/`: the scripted scenes, dev only, with made-up map tiles (`tiles.ts`) around a famous square: never a real place of David's. `energy-tour` plays every energy state, `energy-hovering` must not flicker. The `crm-*` scenes have a made-up CRM (`crm.ts`), and all others have none. In them, Snooze and Undo work.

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
- **Most of the living car's keys aren't confirmed on the car** (docs/architecture.md, "Screens and what they need"). The screens show them once they arrive. The `living-*` and `road-*` scenes have them all.
- **Drive's telltales** (`telltales.ts`) keep their row while any lamp is known, lit or not, so the speed doesn't jump with each turn signal. They're white, since the colors are taken, and coral for a parking brake on the move.
- **A belt warns only when someone surely sits there** (`belts.ts`): the driver once the car goes, the passenger by the seat's sensor. An unknown seat doesn't warn.
- **A road sign shows only once it was heard twice in a row** and is one that exists (`signs.ts`). Between two different limits there's none for a moment, since neither is sure. It looks like the real one, so its red isn't the app's. Over the limit by more than 5 km/h, its ring gets stronger. The speed stays white, and nothing beeps. The `sign-*` scenes have them.
- **A window's position is said in quarters**, never in percent.
- **Words on the picture** (`places.ts`, `Notes.svelte`) go to the points `CarView` reports. While it reports none, tire pressures and part temperatures are tiles under the picture. A wheel that the car hides gets its name and stands over the roof.
- **Inside** is offered only when the car tells something about its inside, never on the road, and Car always opens on Outside.
- **All readings** (`Readings.svelte`, `readings.ts`) leaves out what the car never told. Undecoded answers are only counted, and unfold.
- **On the road nothing asks for a tap**: the settings lose their buttons (the Software row only shows the version, and the acknowledgements' row goes) and keep their switches, and they close by themselves when the car sets off. Also, doors move without easing. A lost link keeps the driving screen for five minutes. Without a gear signal, standing still for 90 s is parked, so a red light doesn't swap the screen.
- **Without the car, the Car screen is about where it is and how it was** (`Parked.svelte`, words in `logic/parked.ts`): the parking time, the map, the last values, the last drive. "Parked" takes the phone's `parked`; without it, it's "Last connected". On its side, the map takes the 3D car's place. Troubles that need David (`needsHim`) come first, and nothing else has a message there.
- **`live.last()` keeps a value forever, `live.get()` drops it** once it says nothing about now. `last` is for the screens that say its age next to it: Car without the car, and Service. Neither calls it live without the link.
- **The map asks for the tiles in sight and nothing more**, since the tile server forbids fetching ahead. Its credit stays visible on it. A missing tile gets another try every 30 s.
- **`connect()` is also the "Allow access" button**: the bridge has no call of its own for the permission.
- **Kilowatts** are current times the blocks' voltage, or the nominal 201.6 V until those arrive.

- **Icons come from libraries, never drawn by us and never emojis** (David, 2026-12-29). Tabler for everything general; Pictogrammers' Material Design Icons only for what Tabler lacks: dashboard symbols, and things only cars have. Road signs and the app's logo are their own.
- **One quiet icon per row at most**, 22 px, at the left of its first line (`.marked` in `app.css`), and 18 px in a tile's label. None next to big numbers. They're hidden from screen readers unless they say something the text doesn't, like the telltales.
- **In the cost breakdown, the icon has the shade of its part of the bar**, so it does the old swatch's job too.
- **An unknown kind gets a neutral icon**: a tool for maintenance and `service/`, three dots for the rest.
- **The acknowledgements' links are text**: the WebView opens no pages, and the bridge has no call for it.

## Traps

- **The 3D car draws only on change**: whatever changes the picture must call `invalidate()`. The one loop is Energy's flows, at 30 frames a second, and `pnpm check-build` counts the frames.
- **One canvas moves between the screens** (`{@attach host}`), which keeps its WebGL context. A second `CarView` would be a second context.
- **The glass car needs its draw order**: parts, flows, the skin's depth, the skin. Without the depth pass, dozens of sheets add up to fog.
- **Hide a door's skin by material**: `visible = false` takes its children along.
- **Leaving frees the WebGL context**, after removing the `webglcontextlost` listener, or leaving counts as a loss. A lost canvas can't be reused, hence `{#key attempt}`.
- **A black car is drawn by its reflections**: change its looks in `createStudio`, not in the paint. The panels below the horizon are what lights its flanks.
- **The lamps are never lit**: no signal tells us whether they're on.
- **The CSP is in the built page only** (`vite.config.ts`), so check the build after adding anything that loads. The model's decoder needs `wasm-unsafe-eval`.
- **The plate's text is never in git.** `src/car/plate.ts` draws it from `VITE_PLATE` in the gitignored `ui/.env.local`, which each worktree needs its own copy of. Without it, `pnpm build` warns and the plates are blank. The dev server draws it only with `&plate` in the URL, so `pnpm shots` stays blank. `dist/` and the APK do hold it.
- **CC BY needs the 3D car's credit in the app.** It's in the acknowledgements, and a test compares it with the model file. `check-build` looks for it too.
