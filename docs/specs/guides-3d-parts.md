# The parts that the guides point at

Every part that a step in `ui/src/guides/` points at. The names are the nodes' names, and `parts.ts` has the same list (a test compares them). **All of them are in the model**, made by `ui/model/workshop.mjs`: read places, movements, and what's only approximate from the nodes, never from here. The model's nose is longer than the real car's, so places differ from a tape measure's. A new part gets a line here, a node there, and a name in `ui/src/car/guideParts.ts`.

## 1. Engine bay

- **`oil-dipstick`**: yellow ring on a thin tube, front of the engine, right of the middle. Pulls up 0.5 m.
- **`oil-filler-cap`**: black cap, 6 cm, on top of the engine toward the car's right.
- **`engine-coolant-tank`**: milky tank with pink inside, 20 × 12 × 18 cm, at the car's right edge by the strut.
- **`inverter-coolant-tank`**: smaller milky tank with pink inside, 12 × 10 × 18 cm, on the car's left, behind the inverter.
- **`brake-fluid-tank`**: small milky tank with yellowish inside, 12 × 8 × 10 cm, in front of the driver, under the edge of the cowl.
- **`engine`**: block and head in one, 55 × 50 × 45 cm, across the car, on its right half.
- **`engine-cover`**: ribbed silver cover on top of it, 52 × 27 cm.
- **`inverter`**: silver box, 35 × 25 × 20 cm, on the car's left.
- **`orange-cables`**: three thick orange cables from the inverter down to the transaxle.
- **`air-filter-box`**: black box with a lid and two metal clamps, 28 × 22 × 18 cm, in front of the engine cover, a bit right of the middle. The lid lifts.
- **`air-filter`**: pleated white panel with a rubber edge, 25 × 18 × 4 cm, in that box.

## 2. Wheels and brakes

- **`wheel-fl`**: rim and tire as one, comes off sideways.
- **`wheel-fr`**: the same.
- **`wheel-rl`**: the same.
- **`wheel-rr`**: the same.
- **`wheel-nuts`**: five nuts on one wheel, front left. The other wheels' are `wheel-nuts-fr` and so on.
- **`wheel-hub`**: what's behind the wheel: flat face with five bolts, 14 cm.
- **`tire-valve`**: black cap at the rim's edge, front left.
- **`brake-disc-front`**: vented, 296 × 28 mm (25 mm at the least), Toyota's 43512-42050. The node is still drawn as the American car's 275 × 25 mm.
- **`brake-disc-rear`**: solid, 290 × 12 mm (10.5 mm at the least), with a drum in its middle for the parking brake.
- **`brake-caliper-front`**: over the front disc, toward the rear.
- **`brake-caliper-rear`**: over the rear disc. Lifts off the pads.
- **`brake-bracket-rear`**: the frame that holds the pads and carries the caliper, two bolts from behind.
- **`brake-pads-front`**: two pads, lining on a metal plate, 18 mm together. The 12 mm of lining are the American car's.
- **`brake-pads-rear`**: two pads, lining on a metal plate, 15 mm together. The 10 mm of lining are the American car's. Slide out of the bracket.
- **`brake-slide-pins-rear`**: two pins with rubber boots, 8 cm, in the bracket. Pull out sideways.

## 3. Under the car

- **`jack-point-front`**: middle of the front crossmember.
- **`jack-point-rear`**: middle at the rear, behind the axle. Not the axle beam, `rear-axle-beam`: that one is wrong.
- **`jack-point-fl`**: on the sill's lower edge, right behind the front wheel, between two notches.
- **`jack-point-fr`**: the same.
- **`jack-point-rl`**: the same ahead of the rear wheel.
- **`jack-point-rr`**: the same.
- **`under-cover`**: the big black plastic tray under the engine, 1.2 × 0.8 m, from the bumper to the front axle. Drops down.
- **`under-cover-flap`**: the flap in it below the oil pan, about 30 × 25 cm. Folds down, with three clips.
- **`drain-plug`**: a 14 mm bolt in the oil pan, on the car's right half.
- **`oil-filter`**: metal can, 65 mm across and 75 mm long, at the front of the engine, low down, pointing down and forward.
- **`transaxle`**: rounded silver case, 40 × 40 × 40 cm, on the car's left half.
- **`transaxle-fill-plug`**: hex plug right behind the right drive shaft, at its height, facing the car's right.
- **`transaxle-drain-plug`**: hex plug straight below that shaft, facing the car's right too.
- **`inverter-coolant-drain-plug`**: a third hex plug, further forward and left, facing the ground. **Mixing these up is the risk of the job**, so all three show at once, with names.
- **`radiator-drain-cock`**: small plastic tap at the radiator's lower corner on the car's left.
- **`exhaust`**: pipe along the middle to the silencer at the rear.

## 4. Between the hood and the windshield: the spark plugs

- **`wiper-left`**: the blade and its arm.
- **`wiper-right`**: the same.
- **`cowl-cover`**: black plastic with an air grille, full width, 1.3 m × 25 cm, at the windshield's lower edge. Slides forward, then up.
- **`wiper-motor`**: motor and rods on one bar, 80 cm, under that cover.
- **`cowl-brace`**: a metal bracket, 25 cm, on the car's left.
- **`cowl-tray`**: sheet metal trough, full width, 1.2 m × 25 cm, below the motor.
- **`ignition-coil`**: black stick with a flat head and a plug, 12 cm. Four in a row, 9 cm apart, at the back of the engine's top.
- **`spark-plug`**: 14 mm hex, 9 cm long, below each coil, at the bottom of a deep hole.

## 5. Inside and in the boot

- **`glove-box`**: the lower one, in front of the passenger. Folds down.
- **`cabin-filter-cover`**: narrow black plastic lid behind it, 24 × 4 cm.
- **`cabin-air-filter`**: pleated white panel, 211 × 193 × 30 mm, slides out toward the seat.
- **`battery-vent`**: grille beside the console, under the right front seat, about 15 × 5 cm.
- **`hybrid-battery`**: in the console between the front seats.
- **`battery-12v`**: gray box with two poles, 24 × 13 × 20 cm, right side of the boot, below the floor.
- **`battery-12v-minus`**: its black cable's clamp with one nut. Lifts off.
- **`boot-side-box-right`**: the storage box over it.
- **`dashboard`**: all of it, without the steering wheel.
- **`air-vents`**: the four in the dashboard.
- **`brake-pedal`**: the wide one in the driver's footwell.
- **`parking-brake-pedal`**: the small one at the far left.

## 6. The rest

- **`radiator`**: behind the bumper, 65 × 40 cm, with two fans.
- **`radiator-hoses`**: two black hoses, 4 cm thick, from the radiator to the engine, one high and one low.
- **`hood`**: the hood.
- **`body`**: all of the paint.
- **`windshield`**: the front one only.
- **`lamps-front`**: all lamps at the front.
- **`lamps-rear`**: all lamps at the rear, the same way.
- **`lamps-plate`**: the two small ones over the license plate, on the tailgate.
