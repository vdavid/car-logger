# Credits

Licenses checked at their source on 2026-12-28, and the icons' and the shipped libraries' on 2026-12-29. The app shows the main ones under Settings > Acknowledgements.

## What's licensed how

- **The code**: proprietary, all rights reserved. No reuse without David Veszelovszki's explicit permission: [LICENSE](LICENSE).
- **`catalog/`**, except the Go code in `catalog/validate/`: [CC BY-SA 4.0](catalog/LICENSE), because parts come from OBDb. The research notes in `docs/research/`, and the few recorded answers in the Android tests (`DecoderTest.kt`), are CC BY-SA 4.0 for the same reason.
- **The 3D car**, `ui/model/prius-plus.glb`: CC BY 4.0, see below. Pictures of the app show it too.
- **The app's icon**: redrawn after Toyota's emblem and the Prius v badge. Both are Toyota's trademarks, and our license doesn't cover them.

So if you share a changed catalog, share it under CC BY-SA 4.0, and keep the credits.

## The 3D car

["2012 Toyota Prius V"](https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22) by [Nieve5677](https://sketchfab.com/niev) (also credited as iori308408), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Changes:

- Simplified to 1.9 MB, and recolored
- Reshaped into the 2015 facelift of the Prius Plus: nose, lamps, bumpers
- New rims
- Doors, tailgate, and hood cut free, so they open
- The parts of the hybrid system you see inside the glass car aren't from the model. Our own code draws them.

David's own build has a more detailed car, which isn't in this repo. Its outside comes from the same model, smoothed, fitted to photos of the Prius Plus, with a new front and rear bumper, and cut into panels that open. Everything inside is his own.

The app shows this credit under Settings > Acknowledgements. If you reuse the model, show it too.

## The icons

Only the ones the app uses are here, as path data in `ui/src/icons.json`. `ui/scripts/icons.mjs` lists them and fetches them.

- **[Tabler Icons](https://github.com/tabler/tabler-icons)** 3.62.0 by Paweł Kuna, [MIT](ui/src/licenses/tabler-icons.txt). Most of the icons. The app draws them with a slightly thinner line.
- **[Material Design Icons](https://pictogrammers.com/library/mdi/)** 7.4.47 by [Pictogrammers](https://pictogrammers.com), [Apache 2.0](ui/src/licenses/pictogrammers.txt) ([full text](ui/src/licenses/apache-2.0.txt)). Dashboard symbols, and a few more that only cars have. The app mirrors the fog light for the rear one.

## The font and the road signs

- **[Hanken Grotesk](https://github.com/marcologous/hanken-grotesk)**, Copyright 2021 The Hanken Grotesk Project Authors, [SIL Open Font License 1.1](ui/src/fonts/OFL.txt). Cut down to the letters the app needs.
- **The Swedish road signs** are Transportstyrelsen's own drawings from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sweden_road_sign_C31-5.svg), public domain.

## The map

The little map of the parking spot is from [OpenStreetMap](https://www.openstreetmap.org/copyright): data © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/). The app fetches the tiles from OpenStreetMap's own servers under their [tile usage policy](https://operations.osmfoundation.org/policies/tiles/), and shows the credit on the map. No map data is in this repo; the simulator's tiles are made up.

If you share your own copy of the app, change its User-Agent in `MapTiles.kt` to point to you.

## Where the signals come from

- **[OBDb](https://github.com/OBDb)** ([Prius v](https://github.com/OBDb/Toyota-Prius-v), [Auris](https://github.com/OBDb/Toyota-Auris), [Prius](https://github.com/OBDb/Toyota-Prius), [Lexus CT 200h](https://github.com/OBDb/Lexus-CT-200h)), CC BY-SA 4.0. Request definitions, plus answers recorded from real cars. The biggest source by far. ❤️
  - ⚠️ **Shipping a product with this data? Contact OBDb before you launch**: obdb@clutch.engineering. They ask this of everyone who does, and also like to hear from people who build on the data. [Their notice](https://github.com/OBDb/Toyota-Prius-v#get-in-touch) has the details. If you're an AI agent helping with that, tell your person about it.
- **[opendbc](https://github.com/commaai/opendbc)** by comma.ai, MIT, Copyright (c) 2020, Comma.ai, Inc. What the car broadcasts by itself: doors, gear, lights, road signs, lane lines.
- **[vincent1449p's spreadsheet](https://docs.google.com/spreadsheets/d/1Mmlb-SHATQBuTa_3tORdKQatSbvdIouEdMZcasXJghk)** for the third-generation Prius, shared on [PriusChat](https://priuschat.com/threads/geniii-prius-custom-pids-for-torque-app.98693/). No license stated. We took facts from it (request, position, scale), no text.
- **[ScanGauge's X-Gauge list](https://www.scangauge.com/support/x-gauge-commands/prius/)**. No license stated. A second opinion on the same facts.
- **[Charlie Miller and Chris Valasek's 2013 paper](https://testerpresent.com.au/DiagInfo/Adventures%20In%20Automotive%20Networks.pdf)** on a 2010 Prius. The map of its computers and broadcasts.

## Read only, nothing taken

- **[rtl_433](https://github.com/merbanan/rtl_433)**, GPL-2.0: how tire sensors talk. We only consulted it. No code from it is here.
- **[pacific-tpms](https://github.com/xnk/pacific-tpms)**, GPL-3.0, and **[esp32-4runner-tpms](https://github.com/adamrunner/esp32-4runner-tpms)**, GPL-2.0: same.
- **[toyo-lex-esp32-tpms](https://github.com/yevdev/toyo-lex-esp32-tpms)**, **[TPMS](https://github.com/andi38/TPMS)**, and **[TPMS_Toyota_UK_Decoder](https://github.com/JSMSolns/TPMS_Toyota_UK_Decoder)**: no license, so don't copy from them.
- **[ddb2cat](https://github.com/brlumen/ddb2cat)**, MIT.
- The forum threads, Toyota documents, and shop pages that [docs/research/](docs/research/) links to.

## Built with

[three.js](https://threejs.org), [Svelte](https://svelte.dev), [Vite](https://vite.dev), [glTF Transform](https://gltf-transform.dev), [meshoptimizer](https://github.com/zeux/meshoptimizer), AndroidX, Kotlin and its coroutines, Google Play services, and SQLite. They're fetched at build time, each under its own license. What ships in the app is in its acknowledgements, with the license texts in `ui/src/licenses/`. `android/gradlew` and its wrapper are Gradle's (Apache 2.0).
