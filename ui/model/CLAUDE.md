# The 3D Prius, with doors that open

Builds `prius-plus.glb` (1.9 MB) from the source PersonalCRM's `scripts/car-model` uses, with the same looks and node names, plus six nodes that turn: `door-fl`, `door-fr`, `door-rl`, `door-rr`, `tailgate`, `hood`. Meters, wheels on y = 0, front toward `+z`, the car's left `+x`. An own npm package, outside the UI's.

```
pnpm install
node build.mjs "$HOME/Library/Application Support/personal-crm/car-model/source-inner/Toyota_Prius_V_2012.obj" prius-plus.glb
node stills.mjs <the CRM's prius-plus.glb>    # screenshots/, rendered headless; look at them after a build
node --test
```

The source and the photos beside it (they show the plate) never enter git.

## Using the file

- **Opening**: each of the six has its origin on its hinge line and `extras` (three.js: `userData`) `{ hinge, openAngle }`. Set `quaternion.setFromAxisAngle(hinge, openAngle * t)`, `t` 0 (closed) to 1.
- **Children** are `<material>-<node>`: `body-door-fl`, `trim-door-fl`, `chrome-tailgate`. Match the longest prefix: `glass-rear-…` is the tinted glass, `glass-…` the clear one. `interior-door-…` is the door's lining.
- **`inner-<node>`** (a part's dark back and edges) and **`opening-<node>`** (the dark frame that stays on the car, at the root) want a dark, matte material. **Hide both while that part is closed**: they'd show faintly through a translucent body and as a thin dark line inside the windows.
- Keep materials single-sided. The cabin's lining faces inward only, which is what lets you see in.
- The credit is in `asset.extras`; the UI has to show it (CC BY 4.0).

## How it works

- `parts.mjs`, `facelift.mjs`, `rims.mjs`, `obj.mjs`, and `geometry.mjs` come from the CRM's pipeline; its `CLAUDE.md` explains them. A change in looks belongs in both. `build.mjs --closed` gives the CRM's file.
- `doors.mjs` sorts parts to doors. The source has a separate sheet for each panel, pane, and handle, so `ownerOf` picks whole sheets by their box. Only three things are cut: the window frames at the B-pillar's groove, the seal under the windows, and the cabin's lining.
- **Doors come off after simplifying**, so a closed car has the same surfaces and normals as the CRM's.
- `solid.mjs`: the pure geometry: a part's outline from one side, cutting along it, and walls that give sheets a thickness.
- The rear lamps sit wholly on the body beside the tailgate, as on the real car, so none of them moves with it. The small front panes stay on the car too.
- The bay under the hood is an empty dark tub: the source has no engine.
