# The living car: everything the sensors say, on the 3D model

David's wish (2026-12-29): whatever the car tells is visible on the model, live: windows, belts, people, lights, doors. And the rest of the data gets a place too, borrowing from Tesla where it makes sense.

**Nothing here claims that this car answers.** The keys below are the UI's side of the deal. Each one arrives once a request is confirmed on the car, so until then only the simulator has them, and everything stays invisible without its key.

## Principles

- **The car is the interface.** A fact that belongs to a place on the car shows there: pressure at the wheel, an open door as an open door. A tile is for what has no place. (Tesla does this on its Controls and climate screens.)
- **Quiet when all is well.** Normal states have no words. Color and motion mean that something wants attention.
- **Unknown looks like nothing**, as everywhere in the app: no lamp lit, belt not drawn, window closed as modeled. Never a guess.
- **A stale lamp is a lie.** Lamps, turn signals, brake lights, and belts show only while live.
- **One motion at a time on the road**, and never one that needs watching.

## Signal keys

All optional. Text values unless noted.

- Windows: `window_fl_pct`, `window_fr_pct`, `window_rl_pct`, `window_rr_pct`: number, 0 is closed and 100 is open. This car tells it finely, so words say "35% open".
- Belts: `belt_driver`, `belt_passenger`, `belt_2l`, `belt_2c`, `belt_2r`, `belt_3l`, `belt_3r`: `on`, `off`. Left and right are the car's own. This is a left-hand-drive car with seven seats.
- People: `seat_passenger`: `occupied`, `empty`. No other seat is known to have a sensor. Someone buckled in is there, and on the road the driver is.
- Lamps: `lights` (`off`, `position`, `low`, `high`), `fog_front`, `fog_rear`, `brake_lights`, `cabin_light` (`on`, `off`), `turn` (`off`, `left`, `right`, `hazard`). The reverse light follows `gear` = `R`.
- Locks: `locks`, `locks_more`: `locked`, `unlocked`. Locked only if both say so.
- Wipers: `wiper_front`, `wiper_rear`: `on`, `off`.
- Climate: `set_c`, `seat_heat_fl_c`, `seat_heat_fr_c`, next to the existing `cabin_c`, `outside_c`, `ac_fan_level`, `ac_w`.
- `steering_deg` (exists): turns the front wheels.

## The model and the scene (`ui/model`, `ui/src/car`)

`CarView` gets one new prop, `state: LivingCar`, computed by a pure, tested function in `src/logic/living.ts` from the live signals:

```ts
type Lamp = 'position' | 'low' | 'high' | 'fogFront' | 'fogRear' | 'brake' | 'reverse' | 'cabin'
type Seat = 'driver' | 'passenger' | '2l' | '2c' | '2r' | '3l' | '3r'
interface LivingCar {
  windows: Partial<Record<'fl' | 'fr' | 'rl' | 'rr', number>>   // 0 to 1
  lamps: Partial<Record<Lamp, boolean>>
  turn: 'off' | 'left' | 'right' | 'hazard'
  seats: Partial<Record<Seat, { person: boolean; belt: 'on' | 'off' | 'unknown'; nags: boolean }>>
  wipers: { front: boolean; rear: boolean }
  steering: number   // degrees at the road wheels
}
```

- **Windows** slide down into their doors, and move with an open door. Each door's pane is its own node with a travel path. The small fixed panes stay.
- **Lamps**: the real lamp areas glow, with a soft bloom of light, plus a light cone on the floor ahead for low and high beam. Position, low, and high look clearly different. Brake lights are clearly brighter than the tail lights. Lamp areas that the mesh doesn't separate get an own small emissive piece in place. Cheap: no real shadows or extra passes per lamp.
- **Turn signals** blink by the page's own clock at the real pace (about 1.4 a second), all corners in step: front, mirror if the car has one there, rear. The car's answers come too rarely to follow each blink. With reduced motion they're lit without blinking.
- **People**: a calm, abstract seated figure per occupied seat, no face. **Belts**: worn is a pale strap over the figure. Not worn, with someone there: the strap hangs by the pillar in coral.
- **`nags`** (someone there, belt off, and the car in motion or in a driving gear): the strap draws itself over the figure and falls back, softly, about every two seconds, for ten seconds. Then it holds still in coral. With reduced motion: coral, still.
- **Cabin view**: pose `cabin`, from above and ahead with the roof and the pillars' upper skin faded out, so all seven seats, figures, and belts show. The cabin light warms it.
- **Wipers** sweep while on. The front wheels follow the steering, on Car only.
- The scene still draws only on change. Blinking, wiping, and nagging are the only new loops, at 30 frames a second and only while they're on screen. `check-build` counts it.
- The GLB stays under 2.6 MB.

## Screens

**Drive.** The 3D car from behind shows brake lights, turn signals, and headlights, as Tesla's does. Above the speed, one row of telltales, only what's on: turn arrows at the edges, lights, high beam, fog, parking brake. Belts: a coral line "Passenger’s belt is off" with the seat drawn, while it nags; it can't be dismissed and needs no tap. Gear as `P R N D B` with the current one lit, once `gear` is known. The battery's power is a bar of light from the middle, with its last half minute sinking away under it (ui/CLAUDE.md, "Drive's power display").

**Car.** The model with labels at the places they're about: pressure at each wheel, "Open" at doors, "50% open" at windows. Under it a segmented switch, _Outside_ and _Inside_ (Tesla's top view, for a phone): Inside is the cabin view with seats, belts, cabin and set temperature, seat heating, fan. Opens on Outside. One status line sums it up, the most urgent thing first: "Passenger window 50% open", "Rear left door open", "Locked, all closed".

**Energy.** Stays. The parts get their temperatures at their labels when known: motor, inverter, battery.

**Trips.** Stays.

**Service.** Stays, plus a row "All readings" at the end.

**All readings** (new page over Service, like Software): everything the car tells, for a curious owner.
- Grouped by where it lives: Engine, Hybrid system, Battery, Brakes and steering, Climate, Body and lights, Dashboard, Tires.
- A search field on top, by plain name and by key.
- A row: plain name, value with unit, age if it isn't live. Tap: the key, the request it came from, the tier, the last change.
- Values that nobody understands yet aren't rows. One quiet line per group counts them: "12 more answers are stored, not understood yet", and unfolds to the raw text.
- Names and groups come from the native side with each signal's catalog entry: `signalInfo: Record<key, { name, unit?, group, request, raw? }>`, sent once by `window.car.receiveSignalInfo(info)` after `ready()`. Without it, the page isn't offered.
- Parked only. On the road the row has no button.

**Later, needs history on the phone:** health cards on Service with a small line per drive: warm-up time and top coolant temperature, long fuel trim, misfires, battery block spread. That's Tesla's "service mode" idea, for this car's own weak spots.

## The driving view

- **Close** below 25 km/h, for maneuvering, and the **road view** above: higher and further back, along the road. Back to close after four seconds below 12.
- The road is a dark surface that fades into the page. It has a lane line only on a side the car sees now (`lane_left`, `lane_right`: `solid`, or `orange` while it's crossed). A crossed one brightens for a moment. A line not heard for three seconds goes, since one from before would be a lie.
- The car ahead (`lead_m`) is a plain gray shape at its real distance, up to 80 m, while its value is under two seconds old. No color for closeness, no warning (David, 2026-12-28).
- **Next, if this car sends lanes and the distance at all**: the phone listens for them far too rarely now, so they'd blink in and out. The step then is one short listen every couple of seconds on the road, with a filter that lets both through (0x412 and 0x2E6), measured against the age of speed, rpm, and current.
- Setting off swings the camera around the car to the back, and parking brings it to the front again, in one move.
- Parked or a red light: `P`, or five seconds of standing after reversing into the spot, is parked. Anything else in gear is still a drive.

## Drive modes and consumption

David's wishes (2026-12-29): the modes subtly somewhere, and the consumption now, for the trip, and since the refuel. Lowering it is a bit like a game to him. He dislikes gamification, so there are no points, streaks, badges, or praise: only his own real numbers, compared fairly.

### Modes

- **Words from the car's own dashboard**, `ECO`, `PWR`, `EV`, each with a small icon, next to the status line at the top. That place is on every screen, belongs to no other thing, and nothing moves when a mode comes or goes. White: the colors are taken.
- Normal mode shows nothing. An unknown or old one neither.
- **EV goes together with both others.** The owner's manual of the 2018 Prius v says so ("EV drive mode", p. 174): it "can be used in conjunction with" them, though power mode may cancel it by itself. ECO and PWR replace each other. PWR ends when the car is switched off, and ECO stays (p. 251). That's the American five-seater, with the same buttons.
- The car beeps when it cancels EV mode, so the app only drops the word.

### What shows when

- **On the road**, three numbers in one row over the total km, which gets smaller for it:
  - _This trip_, the big one, in l/100 km. An arrow says where the last half minute takes it. **That's the answer to "does what my foot does help?"**, long before the number itself moves, and it doesn't need reading.
  - _Usual so far_, the number to beat: the middle of his own trips with similar weather and the same kind of start, **at the same distance**. The first km with a cold engine take a lot on every trip, so whole trips would make each start look bad. It takes five such trips. Until then it's _Since refuel_, from 5 km on, and before that "Cold start" says why the number is high.
  - _Now_: the last ten seconds, in halves, so the digits stay calm.
  - The trip's color goes from green to red as on the Fuel page, against the same trips. Without them, it's white.
- **A red light**, after three seconds: _Since refuel_, how much was electric, and what braking won back stand in for the total km. The row is as high, so nothing jumps, and it goes when the car does.
- **Parked**: Car has one row with the trip's number and the usual. A tap opens the trip: the usual and the lowest of trips about as long, and what was behind it.
- **Away from the car**: the same row for the last trip. Trips has each trip's number, and Fuel has the tank's, against the fuel log's tanks from the same season.
- **What gives way**: the 3D car first, as ever. With a warning, the trip's number loses its color and the red light brings nothing new, so the warning is the only thing that calls. On its side with three warnings, the power display shrinks (ui/CLAUDE.md). The speed and the signs never give way.

### Now, when l/100 km says nothing

- Below about 15 km/h, and standing with the engine on: liters per hour. It has two edges, 12 and 20, so a queue doesn't flip it.
- The engine is off: "Engine off". Not zero, since the battery's energy came from petrol, or will. The trip's average gets that right by itself, once the engine charges it again.
- 30 or more is "30+", for the moment after setting off.

### After the drive

Only what the data shows, and an effect only where it's certain:

- The engine being off, against the usual share: less or more burned, from five points of difference on.
- Braking: how much it won back, and about how many liters that is. **Without praise**: more of it takes more braking, and not having to brake is better.
- A cold engine: its temperature at the start, and after how many km it was warm.
- The battery: ending emptier makes a trip look good, and fuller makes it look bad. On a short trip that can be a tenth of the number, so it says about how many liters it was.

### How good the numbers are

Expected, not measured. The formula, the sources, and the pump's correction are in [fuel-counter.md](fuel-counter.md).

- Now: within about a fifth. The air flow comes every eleven seconds, and rpm fills in between.
- The trip, before the pump has checked it: 5 to 10%. After: 4 to 6% from 5 km on, and more on shorter ones. Mostly the same error for all trips, so comparing them is better than each number.
- Since the refuel: 2 to 4% once checked. A hole in it adds to that, and it says how much of the way was counted.
- The liters next to braking and the battery: about a fifth. Hence "about".
- "Estimated" stands next to the numbers until two full tanks agreed with the pump. That goes for every screen with a number from the count.

### Where the modes may come from

Not confirmed on this car. The public lead is opendbc's newer Toyota file: broadcast 0x3BC has `ECON_ON` (byte 5, bit 0) and `SPORT_ON` (byte 0, bit 2). Its 2010 Prius file doesn't have that frame, and neither has anything about EV mode. So look at 0x3BC while pressing the buttons, and for EV mode at whatever changes with its button.

## Timing

A turn signal lasts a few seconds and a belt should show within two. The poller's medium tier (10 s) is too slow for that. A request that turns out to carry several of these at once should join the fast tier. Decide after the car test.

## Pieces

1. **Scene**: the model, `logic/living.ts`, `CarView`, scenes in the simulator.
2. **Screens**: Drive's telltales, Car's labels and switch, All readings, the bridge's new call on both sides.
3. **The fuel counter** on the phone: [fuel-counter.md](fuel-counter.md). The drive modes still need a source.
