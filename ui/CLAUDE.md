# The car screen

Svelte, TypeScript, three.js, built to `dist/` with relative URLs for the APK's WebView. The contract is [docs/architecture.md](../docs/architecture.md), "UI bridge". The 3D model has [its own docs](model/CLAUDE.md).

```
pnpm dev                  # http://127.0.0.1:21873/?scene=city, the simulator; &t=8 holds it still at 8 s
pnpm check && pnpm test && pnpm build && pnpm check-build
pnpm shots <dir> [scene]  # still screenshots, both ways up, with `pnpm dev` running; `real-parked+settings` opens the settings
```

- `src/logic/`: all decisions, pure and tested: what's live (`reading.ts`), driving or parked (`mode.ts`), words per phase (`screen.ts`), power flow, doors, formats.
- `src/App.svelte`: the layout, one grid per mode and orientation. `src/car/`: the 3D car. `src/sim/`: the scripted scenes, dev only.

## Decisions

- **Three kinds of nothing**: a signal the car never sent leaves no gap (gear, fuel, doors today). One that stopped coming gets a dash. An old one dims (`--old`) and says its age. New signals follow the same rule.
- **Only live values make claims**: power direction, driving mode, and doors ignore old ones. An old "closed" is unknown.
- **Values age by the page's own clock** too, so a silent app can't leave a frozen speed on screen.
- **On the road nothing asks for a tap**: the settings lose their buttons and keep their switches, and they close by themselves when the car sets off. Also, doors move without easing. A lost link keeps the driving screen for five minutes. Without a gear signal, standing still for 90 s is parked, so a red light doesn't swap the screen.
- **`connect()` is also the "Allow access" button**: the bridge has no call of its own for the permission.
- **Kilowatts** are current times the blocks' voltage, or the nominal 201.6 V until those arrive.

## Traps

- **The 3D car draws only on change**: whatever changes the picture must call `invalidate()`. A loop would drain the phone.
- **Leaving frees the WebGL context**, after removing the `webglcontextlost` listener, or leaving counts as a loss. A lost canvas can't be reused, hence `{#key attempt}`.
- **A black car is drawn by its reflections**: change its looks in `createStudio`, not in the paint. The panels below the horizon are what lights its flanks.
- **The lamps are never lit**: no signal tells us whether they're on.
- **The CSP is in the built page only** (`vite.config.ts`), so check the build after adding anything that loads. The model's decoder needs `wasm-unsafe-eval`.
- **The plate's text is never in git.** `src/car/plate.ts` draws it from `VITE_PLATE` in the gitignored `ui/.env.local`, which each worktree needs its own copy of. Without it, `pnpm build` warns and the plates are blank. The dev server draws it only with `&plate` in the URL, so `pnpm shots` stays blank. `dist/` and the APK do hold it.
- The credit in the settings comes from the model file. CC BY needs it there.
