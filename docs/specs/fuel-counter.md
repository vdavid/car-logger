# The fuel counter

How the phone counts what the engine burns (`android/…/core/Fuel.kt`, `Trips.kt`, `Store.kt`). What the page makes of it is in [living-car.md](living-car.md), "Drive modes and consumption".

**The phone only sums. The page divides, compares, and picks the words.** So the phone never sends a consumption.

**Nothing of this was compared with this car yet.** Whether it tells its air flow (`7E0 0110`) shows on the first drives. If it doesn't, the page shows nothing about consumption.

## From air to liters

A petrol engine burns fuel in a fixed proportion to the air it takes in:

    liters per hour = maf_g_s × 3600 / (14.1 × 748 × λ) = maf_g_s × 0.341 / λ

- 14.1 grams of air per gram of fuel, and 748 g per liter, are for E10, the usual 95 in Sweden. For petrol without ethanol it's 14.7 and 745, so 4% less.
- λ is `lambda_commanded`, or 1 while it's unknown or over 30 s old. It's asked rarely, so in practice it's 1. The engine burns richer for the first minutes when cold, and at full power, so those come out a bit low.
- **The fuel trims aren't applied.** They fix an error of the air meter or one of the injectors, and nobody can tell which. In the first case they belong into the formula, in the second they'd add an error. The pump settles it (below).

**How it gets by with one air flow in eleven seconds**: rpm comes every second, and the air for one turn changes much less than the flow. So the meter keeps `maf_g_s / rpm`, for up to 25 s, and multiplies it by each new rpm.

- `rpm` at 0 is no fuel. That's exact, and the common case here.
- After a start, a stretch waits up to 25 s for its first air flow. A run too short to get one takes the last one known.
- An air flow that doesn't fit its rpm (from before a start) is ignored: 1.8 liters can only take in so much.
- Without rpm, speed, or air flow, a stretch isn't counted: neither its liters nor its km. Never a guess.
- Between two speeds more than 5 s apart, nothing is counted.
- **The battery's km count only while the engine's would too.** Not while the air flow rests, and not after an engine stretch got lost, until the next air flow. Otherwise they'd pile up alone, and the average would fall for nothing.

What it can't see: the engine turning without fuel on a long descent. The air still flows then, so it counts a bit too much on hilly trips.

## Asking for it

- The air flow takes its turns with the everyday medium requests while the engine runs, and `engine_load_pct`, which says nearly the same, is asked a quarter as often then. So speed, rpm, and current stay as they were: `PaceTest` measures it, on a car that answers everything with the engine always on.
- When it hangs the adapter or costs the speed, it rests like any candidate, but only for five minutes, then ten, then twenty. The fourth time in a row, it's for the day. Nothing is counted meanwhile.
- Until the car answered it once, it's a candidate like the others, only the first of them.
- **Asking for several numbers in one request (`010C10`) would be better, and isn't possible as things are.** `CommandGate` takes at most three bytes. `ElmSession` would take the answer for a foreign one, since the first number stands between the two names, and make sure of the adapter after each. Both are safety code, so changing them is the owner's decision.
- `fuel_rate_l_h` (`015E`) would be the ECU's own number. If the first drives show that this car has it, it's worth comparing. Only one source may count within a tank.

## What's kept

- **Per trip**, in `trips`: the counted liters and their km (`fuel_l`, `fuel_km`), and the whole way (`driven_km`), all by the speed over time, since the odometer only counts whole km, the liters after 1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, and 200 km (`marks`), the outside and coolant temperature of the first three minutes, the km until 60 °C, and what went into the battery with the engine off and the car moving.
- **Per km of the odometer**, in `fuel_by_km`: about 10,000 small rows a year. It makes "since the refuel" right even when a refuel takes three minutes and the trip goes on, or gets into the CRM days later. The km between two odometer readings come from the speed.
- Both go into the same transaction as the trip, every ten seconds at least, so a crash costs that much. It runs in the service, so it doesn't matter whether the page is open.
- **The database has what was counted, as it is.** The pump's factor comes on top when it's sent, so a better one also corrects old trips, and they stay comparable.
- Trips from before 0.10.0 have none of it.

## Since the refuel

- From the CRM's copy: the newest fueling, if its km is real. If it has none or a guessed one, there's no tank: an older fueling would pass for the last one.
- `km` is the whole way since, and `countedKm` what the liters are for. Days without the phone or the adapter leave a hole. The page says how much was counted. Below 80% it's an estimate on the Fuel page only, and below half it's nowhere.
- A refuel that isn't in the CRM yet leaves the old tank going on, with its date next to it.

## Against the pump

What went into the tank is the best number there is. For two fuelings in a row, at least 150 km apart and with 90% of the way counted:

    factor = the liters filled / (counted liters × km / counted km)

- The CRM doesn't say whether a tank was filled up, and a part-filled one spoils the next one too, the other way around. So of the last five, most have to agree within 6%, and at least two. Their average is the factor, and `checked` is true. Outside 0.8 to 1.25, one doesn't take part.

## What's sent

- In the state, `fuel`: missing until the engine burned something that was counted. `trip` only while the car is live, and only while at least 90% of the way is known. Otherwise the km on the battery would count without those on the engine. `tank` also without the car.
- **`fuel` goes to the page only**, like the parking spot: the tank's day and km come from the CRM. The debug server's `STATE` doesn't have it.
- In `receiveTrips`, every five seconds at most: the trip's new fields.

## Later

- The tank level, if the car ever tells it: a jump would show a refuel before the CRM has it.
- `drive_mode` and `ev_mode`, once somebody saw the buttons change something in what the car broadcasts ([living-car.md](living-car.md), "Where the modes may come from").
