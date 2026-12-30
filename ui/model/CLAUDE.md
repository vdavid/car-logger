# The 3D Prius, with doors that open

The hybrid battery is a model of its own, made with Blender: see "The hybrid battery" at the end.

Builds `prius-plus.glb` (2.2 MB, at most 2.6) from ["2012 Toyota Prius V" on Sketchfab](https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22), with six nodes that turn: `door-fl`, `door-fr`, `door-rl`, `door-rr`, `tailgate`, `hood`. Meters, wheels on y = 0, front toward `+z`, the car's left `+x`. An own npm package, outside the UI's.

```
pnpm install
node build.mjs <the download>/Toyota_Prius_V_2012.obj prius-plus.glb
node stills.mjs [<another.glb>]    # screenshots/, rendered headless; look at them after a build
node fits.mjs --seats two 180x80x40    # does it fit in the car? See "Does it fit?"
node --test
```

The source stays out of git, and so do photos of the real car (they show the plate). The built `prius-plus.glb` is in git, so you only need this to change the car.

## Using the file

- **Opening**: each of the six has its origin on its hinge line and `extras` (three.js: `userData`) `{ hinge, openAngle }`. Set `quaternion.setFromAxisAngle(hinge, openAngle * t)`, `t` 0 (closed) to 1.
- **Children** are `<material>-<node>`: `body-door-fl`, `trim-door-fl`, `chrome-tailgate`. Match the longest prefix: `glass-rear-…` is the tinted glass, `glass-…` the clear one. `interior-door-…` is the door's lining.
- **`window-fl`** … `window-rr` hang in their doors and slide the same way: hinge and angle, around the middle of the pane's own curve, so it stays in its slot. `edge-window-…` in it is the bright cut edge on top; show it only between open and closed. The small panes are fixed.
- **`wiper-left`, `wiper-right`, `wiper-rear`** turn the same way, from resting to the far end. The rear one hangs on the tailgate.
- **`lamp-<kind>-l`** and `-r` (`position`, `low`, `high`, `fog-front`, `turn-front`, `turn-mirror`, `turn-rear`, `tail`, `brake`, `reverse`), plus `lamp-stop`. **There's one `lamp-fog-rear-l` and one `lamp-reverse-r`**, as on the real car. They're patches that lie on the lamps, with UVs from the bottom outer corner, and `extras.shape` for how to draw them. Hide them while they're off. The mirror's and the stop lamp move with their door, the rest are in `lamps-front` and `lamps-rear`.
- **`person`** is one seated figure around the middle of its hips, `extras` `{ worn, loose }` the belt's way as `[x, y, z, nx, ny, nz]` places for someone on the left. It stands at the origin: take it out and copy it.
- **Seats**: `seat-2l`, `-2c`, `-2r` (second row) and `seat-3l`, `-3r`, each on its own. To fold one by `t` (0 to 1): turn its child `back-…` by `openAngle * t` around `hinge`, and shift every node in it that has `extras.move` by `move * t` (the back sinks, the cushion makes room, the headrest goes down). Slide a second-row seat forward along `z` by up to its `extras.slide`. They stand upright and all the way back in the file. The front seats are part of `interior` and don't move.
- **`wheel-fl`** … `wheel-rr` hold a wheel's tire, rims, and (front left) `tire-valve`, around the wheel's middle. `dashboard`, `windshield`, `under-cover`, `lamps-front`, `lamps-rear`, and `lamps-plate` are nodes for a whole thing too, with the painted meshes in them.
- **`workshop-…`** are the maintenance guides' parts: see "The workshop".
- **`lining`** is the cabin's walls and roof, apart from `interior` so a view from above can cut it. The boot is in it too: its floor, wheel arches, and side trim, from `seats.mjs`.
- **`inner-<node>`** (a part's dark back and edges) and **`opening-<node>`** (the dark frame that stays on the car, at the root) want a dark, matte material. **Hide both while that part is closed**: they'd show faintly through a translucent body and as a thin dark line inside the windows.
- Keep materials single-sided. The cabin's lining faces inward only, which is what lets you see in.
- The credit is in `asset.extras`; the UI has to show it (CC BY 4.0).

## How it works

- `obj.mjs` reads the source, `parts.mjs` names its parts and materials, `facelift.mjs` turns the 2012 car into the 2015 one, `rims.mjs` draws the wheels, and `geometry.mjs` is the math. David's personal CRM (another project) shows the same car without doors: `build.mjs --closed` makes that file.
- `doors.mjs` sorts parts to doors. The source has a separate sheet for each panel, pane, and handle, so `ownerOf` picks whole sheets by their box. Only three things are cut: the window frames at the B-pillar's groove, the seal under the windows, and the cabin's lining.
- **Doors come off after simplifying**, so a closed car has the same surfaces and normals as one built without doors.
- `living.mjs`: panes, wipers, and lamps. Lamps are corners in front or rear view, laid onto the named source piece. Front ones follow David's photos (the upright lamp fills only the lower part of its slot). The rear ones follow pictures of a lit 2015 Prius v lamp: three bars are the tail light, the gaps fill in for braking, and below is the turn signal. The lowest field is red on the left (the rear fog lamp) and clear on the right (the reversing light): photos of David's own car show it, and Toyota's European manual says the same. The red strips in the bumper only reflect.
- The wipers' hinges in `living.mjs` were fitted by trying axes until the blades stayed within 5 mm of the curved glass. Another windscreen needs that again.
- `person.mjs`: the figure, as a soft surface around simple shapes, and its belt, pulled tight over it.
- `measures.mjs` (every inside size, its source, and its error), `space.mjs` (the room they make), and `seats.mjs` (what's drawn from it: seats and boot). `packing.mjs` searches, `room-mesh.mjs` reads and writes meshes, `nets.mjs` makes them.
- `solid.mjs`: the pure geometry: a part's outline from one side, cutting along it, and walls that give sheets a thickness.
- The rear lamps sit wholly on the body beside the tailgate, as on the real car, so none of them moves with it. The small front panes stay on the car too.

## The workshop

`workshop.mjs` has the parts that the maintenance guides point at, made from the plain solids in `shapes.mjs`. An illustration: found at a glance, never measured. Looks and most places follow photos of David's own bay, brakes, and underside. **No photo goes into git.**

- **Six groups, each one node** with `extras.workshop`: `workshop-bay`, `-cowl`, `-wheels`, `-under`, `-tools` (jacks and stands), and `-inside`. The app hides them all while loading, and a hidden group costs no drawing. It shows the bay and the cowl while the hood is open (`scene.ts`).
- **A group's `extras.replaces`** names what has to go while it shows: the source's rough brakes, and the flat sheet under the car (`trim-floor`).
- **They bring their own materials**, unlike the rest of the file, whose looks the app decides by name. A part is a node, with its shape in `look-<name>`. Move and turn the part's node.
- **`extras` of a part**: `out` is the way it comes off, in meters. `hinge` and `openAngle` fold it. `marks` are words that belong on it, `{ text, at }`: LOW and FULL are lines only, so the app writes the words. `raised` is how far up the car has to be for a jack or a stand to reach the floor.
- **`approximate` says why a part's place isn't sure.** Show it to the user when a step depends on the place.
- **The left brakes have the plain names**, `brake-disc-rear`. Those on the right are the same shapes mirrored, with `-right`. Nuts and hubs: `wheel-nuts` is the front left, `wheel-nuts-rl` and so on the others. Hide a wheel's nuts with the wheel.
- **`under-cover-flap` hangs in `under-cover`**, and goes with it. Folded down, it leaves an opening below the drain plug and the filter.
- **Three look-alike plugs**: the transaxle's fill plug sits right behind the right drive shaft at its height, and its drain plug straight below that shaft. Both face the car's right. That's from Toyota's drawing and photos of the same transaxle. The inverter coolant's is further forward and left, and faces the ground. Each says so in `extras.tells`. Their colored rings (red, red, and pink, like the fluids) are ours: the real ones are all silver. **From below and from the car's right, all three show.**
- **Jack points are yellow, and nothing else under there is.** `rear-axle-beam` is rust brown and has `extras.notForLifting`.
- **Places fit this model, whose nose is longer than the real one's**, so they differ by up to 15 cm from a tape measure's.
- `hybrid.ts` in the app keeps its own engine, motors, and inverter: it shows them opened up, which the covers here would hide.

## Does it fit?

`fits.mjs` answers whether something fits in the car, for David and for agents who plan a transport. It needs `pnpm install` once, but not the source car. **Ask it instead of judging by the picture.**

```
node fits.mjs 160x80x30                  # length x width x height in cm; tries seven, five, and two seats in turn
# YES (exit 0): lengthwise with two seats, how far it can still move each way, and a picture

node fits.mjs --seats two 270x20x3       # a plank
# TOO CLOSE TO CALL (exit 2): it needs the dashboard's distance, which is a guess: measure dashLength

node fits.mjs --seats two chair.stl      # any .stl (millimeters) or .glb (meters), or several boxes at once
node fits.mjs --fold 2r,3l,3r 90x40x35   # exactly these seats folded; l is the car's left, the driver's side
node fits.mjs --seats two --space room.stl    # the empty room as a closed mesh in meters, for a tool of your own
```

- **Exit codes**: 0 yes, 1 no, 2 too close to call, 3 wrong question. `--json` has the pose too. `--help` lists the rest: `--slide`, `--front`, `--passenger reclined`, `--tailgate open`, `--upright`.
- **Yes** means that it fits, and goes in through the tailgate, even if every size around it is off by its error in the bad direction, plus half a centimeter of air. **No** means that it doesn't even with all of them off in the good one. Anything between is too close, and it names what to measure.
- **The search tries many tilted places**, so a yes is sure within the errors. A no is what a good search didn't find, never a proof. Several things at once only go along the car's axes, and count as their boxes: there, a no is weaker.
- **Things are stiff in it, and so are seats.** It knows nothing about weight, tying down, or the view to the back. It counts nobody's seat as free unless it's folded.
- **`--passenger reclined`**: the manual describes leaning the front seats back flat, without headrests, for resting in a parked car. It forbids driving with cargo on them. Say so when you suggest it. The backs don't fold forward.
- **The picture is only an illustration.** The source car is 4% too high, 2% too narrow, and its rear doors' lining is up to 8 cm too narrow per side, while the room in `space.mjs` has the true sizes. A wide thing may poke through a door in the picture and still fit. It never shows the front seats moved.

### How sure the sizes are

`node fits.mjs --measures` lists them all: `published` by Toyota, `measured` by others, or `estimated` from photos and the source model. Published ones are good to 1 to 3 cm, since nobody says between which points they were taken. Estimated ones to 2 to 8 cm.

**David's tape goes into [`tape.json`](tape.json)**, in centimeters. A number there replaces the one in `measures.mjs`, and counts as good to half a centimeter. `fits.mjs` uses it at once, the drawn car after a rebuild. In order of value, with how to take each in `measures.mjs`:

1. `lengthTwo`: from the boot floor's rear edge to the passenger seat's back, 5 cm above the folded seats, seat where it usually is. Decides most big things.
2. `tailgateLean`: how far the closed tailgate leans in at the top.
3. `dashLength`: from the same edge to the dashboard, between the front seats. For planks.
4. `archHeight`: from the boot floor to the flat top of the wheel arch.
5. `heightMiddle`: from the folded second row up to the roof.
6. `openingWidth` and `openingHeight`, between the rubber seals.
7. `foldedRise`: how much higher the folded second row ends than the boot floor.
8. `archWidth`, `lengthFive`, `floorHeight`, `seatGap`: published or rarely decisive, so only to check.

He should also look under the boot floor: a deep tray, or a spare wheel?

### How the real seats work

The European and Japanese seven-seater, from the Japanese owner's manual (August 2020), Toyota's UK press kit (March 2020), and the ADAC's test (October 2012). The American car has five seats, another floor, and its battery in the back: its numbers don't apply.

- **Second row**: three seats, each sliding (18 cm outside, 16.5 in the middle), reclining, and folding by itself. A lever tilts the back forward, then a button lets it drop flat. From the side doors only.
- **Third row**: two halves. Pulling a lever and pushing the back forward sinks the cushion, and the back's carpet becomes the boot floor. A strap pulls it up again from behind.
- **Before folding**, the headrests go down. They also come off with their release button. The seats themselves are bolted in.
- **The floor is then nearly flat**, with a gap between the rows: pushed all the way back, the second row can damage the folded third one.

### The volumes

Toyota's 232, 784, and 1,750 liters go **up to the roof** and count the 60 liters under the floor. The Japanese 200, 505, and 1,035 are VDA figures. Up to where, no source says; the ADAC got 130, 320, and 685 by its own method. How Europe's were filled isn't published either, so `volumes()` stacks one-liter bricks of 20 × 10 × 5 cm, as the VDA does: 249, 793, and 1,744.

**That agreement is partly made**: the unpublished shapes (the third row's lean, how the pillars and the pockets close in behind) were chosen within what photos show until the volumes came near. So it shows that the room is right as a whole, never that one spot is.

## The hybrid battery

**Its home is `~/projects-git/vdavid/prius-v-model` now**, in `assemblies/hybrid-battery/`. Change it there. What's here is a copy for this version of the app, which loads it from one place, `ui/src/battery/model.ts`.

`battery/battery.glb` (about 300 KB, under 60,000 triangles) is the pack alone, for the battery page: all drawn by `battery/build.py`, with nothing from the car's source model.

```
/opt/homebrew/bin/blender -b --factory-startup -P battery/build.py    # Blender 5.3.1; writes battery.glb through pack.mjs, the same bytes every time
node battery/stills.mjs    # screenshots/battery/, loaded and lit the way the app does it; look at them after a build
```

- **Its frame** is the car's: meters, y up, front toward `+z`, the car's left `+x`. The origin is on the floor, in the middle of the 830 mm long case.
- **`block-1`** … `block-8` hold `cell-<block>-1` … `-7` and `spacers-<block>`. A cell is one mesh with one material, and **all 56 share both**: clone the material before coloring one. Lower its `metalness` too (0.2), or the color looks dull.
- **Which block is where is assumed.** No public source says. The table is `BLOCKS` in `build.py`, and `userData.blocks` of the node `battery`, beside `blocksAssumed`. Say so in the UI. That a block is seven cells in a row is likely, not proven.
- **`case`** holds `case-top` (the lid), `case-front` (the nose's cover), `case-sides` with `case-side-left` and `-right`, and `case-base`. Then `frame` (end plates, straps, rails), `busbars` (with `busbar-lid`), `wiring`, `ecu`, `relays` (with the plug's socket), `service-plug`, `air-channels` (they hide the cells from the side), and `ducts`.
- **`extras.out`** is the way a part comes off, in meters: add it to `position`, times 0 to 1. Lift the upper blocks, `frame-upper`, and the bus bars together. The wiring stays in one piece, so hide it for a full explosion if its loose ends bother you.
- **`service-plug-handle`** turns like the doors: `hinge` and `openAngle`. Closed is folded flat.
- **Only add to a node's `position`, never set its `scale`**: packing puts the size of a mesh into its node. What turns has a node of its own above its mesh, `look-…`.
- A part with several materials becomes a group in three.js, so `traverse` it to fade or color it. Steel and black sheets are two-sided, since one looks into them.
- No baked shadows: the parts come off and fade, and a shadow painted on would stay behind.

### How sure it is

Every size in `build.py` has a grade. **Published** by Toyota: 830 × 220 × 370 mm over all, the cell's 111 × 112 × 14, seven cells per monitoring chip. **Measured** off photos, good to about 10 mm: the outside, the two stacks' places, the 17.5 mm pitch, and the bolts. Three photos were fitted together with their cameras. A later, better fit says that the outer sizes are 5 to 10 mm uncertain, so never claim more than “within about 1 cm”. **Guessed**:

- The look of a bare cell, and its spacers. A photo of a cutaway shows more black and less metal than here; here the cells show more, since they carry the colors.
- The inner end plates, the lower half of the wiring, the junction block's shape, and the depth of the air channels and of the rear ducts.
- The cables' sleeve at the front sticks out of the 830 mm, as the ducts do at the rear. It might be part of them.
- The labels only have the real ones' colors and places, no text. **No photo goes into git.**

### Blender, compared with the scripts here

Written down because the whole car may get rebuilt this way.

- **Better**: beveled edges, triangulating any outline with holes, a normal per corner, shared meshes, and the glTF export come with it, where `solid.mjs` and `shapes.mjs` had to be written. A build takes seconds and repeats to the byte. The same script could bake, cut solids from each other, or smooth curved panels; the battery needed none of that, so it's untested here.
- **No better**: the pressed sheets, corrugated tubes, and lofted ducts are still our own math, about as long as it would be in JavaScript. What made the model look right was measuring the photos, and `sheet()`: points only where the metal bends, and normals from the pressed heights.
- **Worse**: a big program with its own Python, which the tests can't call, so they check the finished file. Its vectors have single precision: normals from differences of points showed as facets on flat steel. It ends with 0 even after an error, so `build.py` sets the code. Its export still needs `pack.mjs`.
- **For the car**: use it for mechanical parts. A painted body is different work, curved panels that have to meet in smooth reflections, and this battery says nothing about how well that would go.
