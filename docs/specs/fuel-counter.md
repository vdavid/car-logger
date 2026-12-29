# The fuel counter: what the phone has to do

The page is ready ([living-car.md](living-car.md), "Drive modes and consumption"). It shows nothing until the phone sends `fuel` and the new fields of a trip. This is the native half, not built yet. The page's side of the contract is `FuelCount` and `TripSummary` in `ui/src/bridge.ts`.

**The phone only sums. The page divides, compares, and picks the words.** So the phone never sends a consumption.

## From air to liters

A petrol engine burns fuel in a fixed proportion to the air it takes in:

    liters per hour = maf_g_s × 3600 / (14.1 × 748 × λ) = maf_g_s × 0.341 / λ

- 14.1 grams of air per gram of fuel, and 748 g per liter, are for E10, the usual 95 in Sweden. For petrol without ethanol it's 14.7 and 745, so 0.329, 4% less.
- λ is `lambda_commanded`. While it's unknown or over 30 s old, take 1. It only leaves 1 when the engine is cold or works very hard.
- **Don't apply the fuel trims.** They fix an error of the air meter or one of the injectors, and nobody can tell which. In the first case they belong into the formula, in the second they'd add an error. The pump settles it (below).

Which source wins:

1. `rpm` at 0: no fuel, whatever the others say. This is the common case here, and it's exact.
2. `fuel_rate_l_h`, if this car answers `015E` with something that moves with the engine. It's the ECU's own number, so it needs no formula. Its steps are 0.05 l/h.
3. `maf_g_s` with the formula.
4. Neither within 5 s while the engine runs: the stretch isn't counted, neither its liters nor its km. Never fill it with a guess.

- One trip, one tank, one source: a tank that began with one goes on with it. Log both as samples, so they can be compared.
- **The engine can turn without fuel**, on a long descent. The air still flows then. If `o2_b1s1_pump_lambda` reads 1.5 or more while `rpm` is above 1000, it burned nothing. If the car doesn't answer it, that's an error of a few percent on hilly trips.
- Multiply each rate by the time to the next one, at most 5 s.

## Asking often enough

`maf_g_s` is a `candidate` in the tier `slow` now. Counting needs it every second or two, and the adapter's four questions a second are taken.

- **Ask for several at once.** Service 01 takes up to six numbers in one request, and one answer has them all: `010D0C1044` is speed, rpm, air flow, and commanded λ. That would replace two of the three fast requests and add two values for free. It stays service 01 and within `CommandGate`'s seven bytes. The answer has several frames, and the decoder has to split it: each number is followed by its own data, and the lengths are in `standardLengths`.
- Try it by hand on the parked car first, engine on: `scripts/car.sh`. If the car or the adapter refuses, make `maf_g_s` `fast` while `rpm` isn't 0, and leave it out while it is.
- `fuel_rate_l_h` too, if it answers.

## What to keep

**Per trip**, new columns in `trips`, all nullable, in `TripMeter`:

- `fuel_l`, `fuel_km`: the counted liters, and the km they're for. These km come from the speed over time, since the odometer only counts whole ones.
- `marks`: JSON, `[[1, 0.09], [2, 0.16], …]`: the counted liters when `fuel_km` passes 1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, and 200.
- `outside_c`, `coolant_start_c`: the first good reading within two minutes of the start.
- `warm_km`: `fuel_km` when `coolant_c` first reaches 60. Not set if the trip started above that.
- `regen_kwh`: current × pack voltage over time, while the current goes in, `rpm` is 0, and the speed is above 0. With 201.6 V until the blocks' voltage arrives.

**Per odometer km**, a new table `fuel_by_km (km INTEGER PRIMARY KEY, liters REAL, counted_km REAL)`, added to with each step. It's what makes "since the refuel" right even when a refuel takes three minutes and the trip goes on, or gets into the CRM days later. About 10,000 small rows a year, and nothing older than three years is needed.

**`checked` and its factor**, in `state`.

All of it in `Store`'s transaction for the trip, every 10 s as now, so a crash costs that much. It runs in the service, so it doesn't matter whether the page is open.

## Since the refuel

- **From the CRM's copy**: the newest fueling with a `km` that isn't `km_estimated`. `tank.on` is its day, `tank.km` the odometer now minus its km, and `liters` and `countedKm` the sums of `fuel_by_km` from there on.
- **From the tank level**, when it's newer than the CRM's: `fuel_pct` is at least 15 points higher than before a stop, in two readings a minute apart. Then the odometer and the day of that moment. The CRM's entry replaces it once it's there, if they're within 5 km. If the car never tells the level, there's only the CRM.
- Days without the phone, or without the adapter, leave a hole: `countedKm` stays behind `km`. The page says so, and shows nothing below half.

## Against the pump

What went into the tank is the best number there is. For each pair of full fuelings with at least 90% of the km between them counted:

    factor = the liters filled / (counted liters × km / counted km)

- Use the median of the last five, once there are two. Outside 0.8 to 1.25 something else is wrong: don't use it, and log it.
- The CRM doesn't say whether a tank was filled up. A half one makes a factor far from 1, and the median ignores it.
- `checked` is true from two pairs on. Keep the raw sums in the database, and multiply when sending. So a better factor also corrects old trips, and they stay comparable.
- A new source starts over with a factor of 1 and `checked` false.

## What to send

- In the state, `fuel`: missing until there's a source. `trip` with full precision, since the page subtracts one from the next, and `ts` of the last addition. It grows about once a second. While the engine is off, it keeps going: the km and `ts` rise and the liters don't. `tank` also without the car, for the Fuel page.
- In `receiveTrips`: the new fields. Also send it when the car comes to a stand, at most every 10 s, so the red light shows this trip's numbers. The running trip needs `outsideC` and `coolantStartC` as soon as they're known: they pick what it's compared with.
- `drive_mode` (`eco`, `normal`, `power`) and `ev_mode` (`on`, `off`, or 1 and 0) as signals, from wherever they turn out to be. Medium tier: they go from the screen after 30 s without news.

## Order

1. The combined request, on the parked car.
2. `maf_g_s`, `lambda_commanded`, and `fuel_rate_l_h` logged for a few drives. Compare them by hand with one tank.
3. `TripMeter`, `fuel_by_km`, the migration, and a test that replays a logged drive.
4. `fuel` in the state, and the trips' new fields. From here on, the screens show it as estimated.
5. The tank and the pump's factor.
