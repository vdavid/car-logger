# The 3D Prius, with doors that open

Builds `prius-plus.glb` (2 MB, at most 2.6) from ["2012 Toyota Prius V" on Sketchfab](https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22), with six nodes that turn: `door-fl`, `door-fr`, `door-rl`, `door-rr`, `tailgate`, `hood`. Meters, wheels on y = 0, front toward `+z`, the car's left `+x`. An own npm package, outside the UI's.

```
pnpm install
node build.mjs <the download>/Toyota_Prius_V_2012.obj prius-plus.glb
node stills.mjs [<another.glb>]    # screenshots/, rendered headless; look at them after a build
node --test
```

The source stays out of git, and so do photos of the real car (they show the plate). The built `prius-plus.glb` is in git, so you only need this to change the car.

## Using the file

- **Opening**: each of the six has its origin on its hinge line and `extras` (three.js: `userData`) `{ hinge, openAngle }`. Set `quaternion.setFromAxisAngle(hinge, openAngle * t)`, `t` 0 (closed) to 1.
- **Children** are `<material>-<node>`: `body-door-fl`, `trim-door-fl`, `chrome-tailgate`. Match the longest prefix: `glass-rear-…` is the tinted glass, `glass-…` the clear one. `interior-door-…` is the door's lining.
- **`window-fl`** … `window-rr` hang in their doors and slide the same way: hinge and angle, around the middle of the pane's own curve, so it stays in its slot. `edge-window-…` in it is the bright cut edge on top; show it only between open and closed. The small panes are fixed.
- **`wiper-left`, `wiper-right`, `wiper-rear`** turn the same way, from resting to the far end.
- **`lamp-<kind>-l`** and `-r` (`position`, `low`, `high`, `fog-front`, `turn-front`, `turn-mirror`, `turn-rear`, `tail`, `brake`, `reverse`), plus `lamp-stop` and `lamp-fog-rear`: patches that lie on the lamps, with UVs from the bottom outer corner, and `extras.shape` for how to draw them. Hide them while they're off. The mirror's and the stop lamp move with their door.
- **`person`** is one seated figure around the middle of its hips, `extras` `{ worn, loose }` the belt's way as `[x, y, z, nx, ny, nz]` places for someone on the left. It stands at the origin: take it out and copy it.
- **`interior-row3-l`, `-r`** are two seats the source doesn't have. **`lining`** is the cabin's walls and roof, apart from `interior` so a view from above can cut it.
- **`inner-<node>`** (a part's dark back and edges) and **`opening-<node>`** (the dark frame that stays on the car, at the root) want a dark, matte material. **Hide both while that part is closed**: they'd show faintly through a translucent body and as a thin dark line inside the windows.
- Keep materials single-sided. The cabin's lining faces inward only, which is what lets you see in.
- The credit is in `asset.extras`; the UI has to show it (CC BY 4.0).

## How it works

- `obj.mjs` reads the source, `parts.mjs` names its parts and materials, `facelift.mjs` turns the 2012 car into the 2015 one, `rims.mjs` draws the wheels, and `geometry.mjs` is the math. David's personal CRM (another project) shows the same car without doors: `build.mjs --closed` makes that file.
- `doors.mjs` sorts parts to doors. The source has a separate sheet for each panel, pane, and handle, so `ownerOf` picks whole sheets by their box. Only three things are cut: the window frames at the B-pillar's groove, the seal under the windows, and the cabin's lining.
- **Doors come off after simplifying**, so a closed car has the same surfaces and normals as one built without doors.
- `living.mjs`: panes, wipers, lamps, and the third row. Lamps are corners in front or rear view, laid onto the named source piece. Front ones follow David's photos (the upright lamp fills only the lower part of its slot). The rear ones follow pictures of a lit 2015 Prius v lamp: three bars are the tail light, the gaps fill in for braking, and below are the turn signal and the reverse light. **The one rear fog lamp, left in the bumper, is a guess**: no photo shows it lit.
- The wipers' hinges in `living.mjs` were fitted by trying axes until the blades stayed within 5 mm of the curved glass. Another windscreen needs that again.
- `person.mjs`: the figure, as a soft surface around simple shapes, and its belt, pulled tight over it.
- `solid.mjs`: the pure geometry: a part's outline from one side, cutting along it, and walls that give sheets a thickness.
- The rear lamps sit wholly on the body beside the tailgate, as on the real car, so none of them moves with it. The small front panes stay on the car too.
- The bay under the hood is an empty dark tub: the source has no engine.
