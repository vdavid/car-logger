# Battery, fault code, and 12 V history

David's wish (2026-12-30): the Service screen's rows “Battery blocks”, “Fault codes”, and “12 V battery” open pages of their own, with a picture of the hybrid battery, every part of it that the car tells about, and history that helps to notice a problem early.

## What the car tells

- **Eight block voltages in one answer** (7E2 `2181`), and a resistance per block (`2195`). Scales from OBDb.
- **No single cells.** Toyota's rescue guide for the Prius+ has 56 lithium cells of 3.6 V in series, 201.6 V. The car counts eight blocks, so a block is seven cells. That division is ours, and nobody has opened this battery to check. “Per cell” is always a block's voltage divided by seven, and the page says so: one weak cell among seven hides in it.
- **The 12 V battery's own temperature** (7E2 `2141`, byte 4), called “auxiliary battery temperature” by OBDb for the Prius v and the CT 200h.
- **Not which block sits where**, and not where the temperature sensors are. The picture's order is assumed, and the page says so.
- **Fault codes** from the engine and the hybrid computer only, and the km since they were cleared.

## What the pages don't claim

- **No percentage per block.** Voltage says how full a lithium cell is only at rest, and only with that very cell's curve, which isn't published. The cells are NCA ([Nikkei, 2011](https://www.nikkei.com/article/DGXNASFK21033_R20C11A9000000/)). A published NCA model (Kim et al. 2011, in PyBaMM) comes close to one owner's log between 40 and 62%, and there it's nearly a straight line: about 0.057 V per block for each percent. So a percentage would say nothing that the volts don't. The page only uses the slope, to say what a difference between two resting blocks means.
- **No alarm colors for blocks.** Toyota's limit for this battery wasn't found. The numbers around the web (0.3 V, or over 1 V) are for the nickel packs, and Service's old 0.3 V mark came from there. It's gone.
- **No percentage for the 12 V battery while the car charges it.** Around 14.6 V is the charger's voltage.
- **Silence isn't health.** Between two drives nobody asks for codes, so those stretches are drawn as unknown.

## Comparing blocks

- **Only within one answer.** Its eight values were measured together. Two answers are seconds apart, and the load changes the voltage by more than the blocks differ.
- Each block's distance is from that answer's median, in millivolts.
- The current says what the battery was doing: **resting** within 5 A, **working** from 15 A out, **charging** from 15 A in. In between, and when the current was in another state within the next three seconds, an answer counts for the totals only.
- A block that sags more than the others under load and rises more while charging has a higher resistance. One that's lower in all three states has less charge. That's the difference the page shows.
- The car's own resistance is a whole number of milliohms. It depends on temperature, so its trend only compares drives with the battery within 5 °C of the latest one. If all blocks have the same number that never changes, the page says that it may not be a measurement.

## The 12 V battery at rest

- **The adapter measures it for free**: `ATRV` asks the adapter, not the car. The poller already sends it while a connected car is silent. Those readings are kept now, at most one every five minutes, with how long ago the car last answered. There's one more at the start of each connection, before the first question to the car: that one is new. The car isn't woken up, no connection lasts longer, and nothing connects more often. An adapter that goes quiet over it is reset once and never asked for it again (`AdapterVoltage`); then there are no rested readings.
- So a rested reading comes when the app connects before the car is switched on. The page says how: open the app next to the car first.
- **The adapter may be off by a volt or more.** When the car was already on at that first reading, its own 12 V value (`system_12v`) follows within two minutes. The middle of at least three such pairs corrects the adapter. Until then there's no percentage.
- **Percent, as a range, only after four hours of rest**, from two battery makers' tables for AGM batteries: East Penn (form 0004: 12.8, 12.6, 12.3, 12.0, 11.8 V for 100, 75, 50, 25, 0%) and EnerSys (Odyssey manual: 12.9, 12.6, 12.2, 11.9, 11.5 V), with 0.1 V of doubt either way, since the adapter counts in tenths. Four hours is EnerSys' number.
- “Car on, not READY” voltages are shown, without a percentage: the electronics draw a lot then.
- David's own checks come from the service log's entries in the category `12V battery check`. The page takes `readings` if the CRM sends them. Otherwise it reads the comment, and only if it's sure: four voltages joined by “then”, or labelled ones. Anything else shows as an entry without numbers.

## Where the history comes from

The phone deletes samples once the server has them, so the server sums them up.

- `GET /v1/history?device=<uuid>`: one record per drive (a trip), worked out from the stored samples, old raw answers included. The server keeps them in memory and works out only what an upload changed. **No table and no migration**, so stored drives can't be touched, and a better way of counting applies to all of them.
- The phone fetches it when one of the pages opens, and after the uploads that follow a drive. It keeps the last good one for offline.
- `through` is the highest `seq` the server has from this phone. The phone adds what it has above that, summed up by the same rules (`DriveHistory.kt` and `history.go`, held together by `catalog/history-golden.json`). So nothing is missing and nothing counts twice.
- **Everything is whole numbers and sums**: millivolts, tenths of a degree. So two halves of one drive add up exactly.
- **The phone's key may read this route**, which holds when the car was in use, voltages, temperatures, codes, and the km since the codes were cleared, so also about how far each drive went. That's fine: it's David's data on his NAS and his phone (AGENTS.md).
- An older server answers 404. Then the pages show what's still on the phone, and say that the rest isn't there. An older phone never asks.

## The pages

- **Hybrid battery**: the picture, with the blocks from light (higher) to dark (lower), and a tap picks one. A row per block. “How they differ” by what the battery does. History over a drive, a month, or everything: the picked block against the others, how far apart they are, and resistance.
- **Fault codes**: now, when last cleared, then each known code with first seen, last seen, and how long it was there: at least from the first to the last time it was seen, at most between the clean checks around that. “Cleared” only if the km since clearing started over in that gap.
- **12 V battery**: voltage over time, drives tinted, rested readings and David's checks as dots, temperature below.

The battery picture is a component of its own (`ui/src/battery/`), and `model.ts` in there is the only place that knows the model's file. The contract with it: named nodes `block-1` to `block-8`, and in them `cell-<block>-<n>`. The file is a copy from `prius-v-model`, `assemblies/hybrid-battery/`. Its sizes are right within about 1 cm.
