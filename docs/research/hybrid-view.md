# The hybrid view: energy flowing inside a see-through car

Research from 2026-12-28: David's photos, a throwaway prototype, and what to build. Nothing here is in the app yet.

## Recommendation

1. **Build the energy view.** It works and looks good at phone size. All six states read at a glance, mostly from color and which parts light up.
2. **Then model the engine bay under the opening hood.** David's photos cover nearly all of what you see from above, and the hood opens onto an empty tub today.
3. **Skip a detailed underbody.** The camera never goes below the ground, and most of the real one is flat black plastic. A plain floor is enough, if anything.

## The prototype

- The body is one glass skin, brightest at its edges. The model is the existing `prius-plus.glb`, with different materials only.
- The parts are generated in code: 43,000 triangles, no download. The whole prototype is 17 KB of unminified source.
- Colors: amber is fuel and the engine's force, blue is electricity leaving the battery, green is electricity going in. Blue and green are the app's own `--use` and `--charge`.
- The battery's cells light up to its charge, and the tank is filled to a level (fixed at 60% in the prototype).
- Tested as stills only, at 448 × 997 on a Mac. **Not tested: motion, and speed on David's phone.**

What it took to look good, worth keeping:

- **Draw the inside first, then the skin's depth, then the skin.** Otherwise dozens of layers of sheet metal stack up into fog.
- **Look from the front left, high up** (azimuth 23°, elevation 48°). The app's parked view (elevation 11°) hides the parts behind each other. From behind, as in the driving view, the bay is far away and small.
- **Flows show through parts, faintly solid.** The path from engine to wheels runs inside the housings, so hiding it leaves the most important flow invisible.
- **Don't add up light.** Additive glow turned amber and green white where they cross. Taking the brighter of the two keeps the colors.
- **Only dark parts stay dark.** Tinting everything on an active engine made it brown, so only its ribbed cover warms up.

Weak spots:

- The bay is about a third of the picture's width, so generator and motor are small. A close-up view of the front half looks great and could be a tap away.
- The far front wheel is mostly hidden behind the engine.
- With engine and battery together, the wheel ring is blue only. It should be both colors.
- Direction is subtle in a still. The moving pulses should make it clear, but David has to judge that.
- The label lines are placed by hand for this one view. A car that turns needs them to follow, or to go away.

## Where things sit

- **Engine**: across the bay on the car's right (its passenger side here). **Inverter**: on the car's left, above the transaxle. David's photos show both.
- **Generator, gears, motor**: in one housing beside the engine, under the inverter. The order from the engine out (generator, gears, motor) is from general knowledge of this transaxle, not checked against a drawing.
- **Hybrid battery**: under the center console, lithium, 56 cells, 201.6 V. **12 V battery**: right side of the cargo area. **Fuel tank**: 45 L, under the car, with the fuel line along the center. All from [Toyota's rescue guide for the Prius+](https://manuals.plus/m/ba8eb826079601a6e2b27a4eeac84a4fff7545d07100293005ff7c5395315c14).
- The prototype puts the tank under the second row. That and all sizes are estimates by eye.
- The prototype's high-voltage cable takes a shortcut through the cabin's front. The real one runs under the floor.

## From signals to states

Inputs that exist now: `speed_kmh`, `rpm`, `hv_current_a` (all about once a second), the block voltages for kW, `hv_soc_pct`, and `fuel_l`. `ui/src/logic/power.ts` already makes the same decisions in words, so **extend `powerFlow` to return the state** and let words and picture share it.

With the engine on meaning `rpm > 0`, and the battery resting below 2 A:

- **Standing still**: speed 0, engine off. The battery still feeds the car's electronics, so show its kW and no flow to the wheels.
- **Driving on battery**: moving, engine off, current out.
- **Engine drives**: moving, engine on, battery resting.
- **Engine drives and charges**: moving, engine on, current in.
- **Engine and battery drive**: moving, engine on, current out.
- **Braking charges battery**: moving, engine off, current in.

States the brief didn't name, but the car has:

- **Engine charges, standing still**: speed 0, engine on, current in. The engine-to-generator flow without the wheels. Common on cold mornings, so it needs building.
- **Engine warming up**: speed 0, engine on, battery resting. Fuel to engine only.
- **Coasting**: moving, engine off, battery resting. No flows, wheels turning.
- **Unknown**: any of the three inputs is missing or old. Show the glass car with unlit parts. A wrong arrow is worse than none.

What these signals can't tell:

- **Braking with the engine turning.** It looks the same as "engine drives and charges". Falling speed is a hint, and `engine_load_pct` helps, but it arrives only every 10 seconds.
- **An engine that spins without burning fuel**, as on a long descent. `rpm` alone would show a fuel flow that isn't there.
- **How the engine's power splits.** In this drivetrain part of it always goes through the generator to the motor, even while the battery rests. The prototype leaves that out, and the view should be honest that it's simplified.

Other rules:

- **The sign of `hv_current_a` must be confirmed first.** It's one reading so far ([catalog notes](../../catalog/CLAUDE.md)). If it's wrong, blue and green swap.
- **Readings a second apart don't belong together exactly.** Hold a state for two readings before switching, except into braking.
- **More kW means faster, brighter pulses.** Fuel has no measured flow, so give it one fixed speed.
- **Motor data would fix most of the gaps.** On the normal third-generation Prius, [a PriusChat thread](https://priuschat.com/threads/geniii-prius-custom-pids-for-torque-app.98693/) puts the generator's speed in `2161` and its torque in `2167` (hybrid ECU), and lists the same values for the motor. Speed times torque gives each one's real power and direction. Untried on this car, and each extra request slows the fast ones.

## What's worth modeling

Work is in agent sessions, one being a build plus a few rounds of looking at stills. Sizes are estimates after the model's compression.

- **Energy view: two sessions, no file size.** One for the scene and states with tests, one for motion, labels, and the phone. Generate the parts in code, as the prototype does.
- **Engine bay under the hood: two to three sessions, about 150 to 300 KB.** Worth it: the ribbed silver cover with its lettering, the black air filter box and its bent pipe, the inverter with the three orange plugs, the two coolant tanks with pink liquid, the brake fluid tank, the fuse box, the yellow dipstick ring, the front cover panel, and the vent panel under the windshield. The colors do most of the work.
- **The same engine and inverter in both views**, so the glass car and the open hood agree. The energy view's shapes are a base, and the bay adds the covers on top.
- **Plain floor with an exhaust and rear axle: one session, about 50 KB.** Only if the camera may ever look from below. Then also show it on a service screen (oil filter, drain plug, jacking points), where it would be useful.

Clutter, leave out:

- Hoses, wiring, clamps, bolts, and warning stickers beyond a few. At phone size they turn into noise.
- Pistons, gear teeth, and planetary gears. They're hidden or a few pixels wide.
- Exhaust, suspension, and brakes in the energy view. They carry none of the energy it explains.
- The 12 V battery in the energy view. A small part in the back that never changes, already shown as a number.

Cost to watch: the car alone is most of the 430,000 triangles the prototype draws per frame, partly because the skin is drawn twice. The current view draws only on change, but flows need a running loop. Cap it at 30 frames a second, stop it when nothing flows or the page is hidden, and measure on the phone before polishing.

## David's photos

From Immich, copied to `/private/tmp/claude-501/s/265851923748/scratchpad/hybrid/photos/`, which is temporary. File names start with the date.

- 2023-07-16: the whole engine bay from the front. **The best one to model from.**
- 2023-07-16: close-up of the inverter's coolant tank, the brake fluid tank, and the orange cables.
- 2023-07-20: the whole bay again, closer, from slightly to the left.
- 2023-09-25: the car's left half of the bay, with the fuse box.
- 2026-11-20: the two tanks again, three years later.
- 2024-08-20: the black panels under the car, from the side.
- 2026-03-22, four photos from the oil change: the front subframe, a wide view under the front, the floor panel with the heat shield, and the oil pan with the filter.
- 2026-11-20, four photos from the brake job: the rear spring and damper, the disc, the caliper, and the knuckle.
- 2023-08-10: a fresh weld on an exhaust pipe. Unclear if it's this car (it looks rusty for a four-year-old one), so don't model from it.

The other engine bays that turned up (2023-11, 2024-04, 2026-05) belong to other cars, one of them an older Prius.

### Shot list

The first three are enough for the engine bay. Engine off and cool, hood up, daylight without hard shadows.

1. Straight down over the middle of the bay, phone held high, everything from fender to fender in the frame.
2. From the car's right side, over the fender, across the bay. Then the same from the left. This gives the heights.
3. The underside of the open hood, and its hinge.
4. The center console between the front seats, from the back seat, with a tape measure or a phone beside it: how long, wide, and high the battery's housing is.
5. Only if the underbody gets built: next time it's on a lift, three photos straight up (front, middle, back), and one along the exhaust.

## Files

All temporary, in `/private/tmp/claude-501/s/265851923748/scratchpad/hybrid/`:

- `stills/`: one per state, `all-states.png`, and `closeup-charge.png`.
- `code/`: `node shoot.mjs <folder>` renders the stills. `node shoot.mjs serve` runs it live at `http://127.0.0.1:21987/?live=1`, where a click shows the next state.
