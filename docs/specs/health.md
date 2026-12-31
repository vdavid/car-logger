# The Health page

David's wish (2026-12-31): the exhaust gas recirculation's (EGR) flow on the Service page, with its history, and whatever else helps to find out what's wrong with an old Prius.

## Who does what

- **The server** works out facts per drive from the stored samples (`server/health.go`, `GET /v1/health`), so old drives count and a better way of counting applies to all of them. It judges nothing.
- **The phone** keeps the last answer for offline (`HealthCopy.kt`) and shows its age. What isn't uploaded yet is missing, apart from the self-tests, which the phone reads itself (`SelfTests.kt`).
- **The page** judges (`ui/src/logic/health.ts`): one function per card, with its limits, its words, and what to do next. Tests: `health.test.ts`.

## Rules for judging

- **One odd value isn't a fault.** “Look into it” takes three readings that agree (medians), or two failed results of the car's own test. Exceptions: a coolant of 110 °C, a 12 V system under 11.8 V right now, and stored fault codes.
- “Not sure yet” is for too little data and for values without any known limit. It's no warning.
- Each card says how many readings it rests on, and where its range comes from. A limit that nobody published is called the app's guess.
- Without a limit, a value is compared with this car's own past: the median of the last five drives against the first ten, from 20 drives on.

## Self-tests (service 06)

- The car runs them by itself while driving. Asking reads the last result and starts nothing.
- An answer is records of nine bytes: monitor, test, scale, then value, minimum, and maximum. The scales are SAE J1979's. `selftests.go` and `SelfTests.kt` have the same table, and `catalog/self-tests-golden.json` holds them together.
- A limit at the end of its range (0 or FFFF, for signed ones 8000 or 7FFF) means that there's none.
- **All three numbers 0: the test hasn't run**, so there's no result. Toyota's manual for the 2006 Prius says that the results are lost when the car is switched off, so the app reads them on a warm engine, and again a while later.
- A repeated result is the same one: the car keeps it until the test runs again. So only a changed one counts.
- This car lists 01, 02, 21, 31, and A1 to A5 (its own masks), and no valve timing test (35).

## Limits and where they're from

- **EGR flow** (monitor 31, test BD, kPa): what the intake's pressure gains when the EGR valve opens. Owners on [PriusChat](https://priuschat.com/threads/techstream-egr-valve-blockage-data.206024/page-3) see 20 to 22 after a cleaning, and call anything
  under about 15 a sign of clogging. Common experience, not Toyota's. The test can't tell the four small holes in the intake manifold apart.
- **Catalyst** (21, A9): the car's own minimum. European cars [mostly read right above it](https://priuschat.com/threads/p0401-code-and-egr.249956), for years, so a small distance means nothing.
- **Oxygen sensors** (01 and 02): the car's own limits. 07 and 08 are SAE's names, 8E, 91, and 8F are from Toyota's repair manual, as owners posted it.
- **Misfires** (A2 to A5, tests 0B and 0C, and the running counts in `7E0 2145`): the car has no limit there. Ten in a drive is the app's guess.
- **Fuel mixture**: short plus long trim, in closed loop from 60 °C on. 10% is what repair shops go by.
- **Lambda**: 1 ± 0.03 is the EU's limit at an inspection (directive 2014/45/EU, annex I, 8.2.1.2), measured at the tailpipe. The car measures ahead of the catalyst.
- **Engine temperature**: the thermostat of the 2ZR-FXE opens at 80 to 84 °C (Toyota's repair manual). “Steady” is the highest temperature that held for two minutes. Only drives with 15 minutes of moving and eight known minutes after the first ten count, since a short winter drive never gets there.
- **12 V**: 12.3 V after four hours at rest, from the two makers' tables in [battery-history.md](battery-history.md). The 13.5 V for charging is the app's guess. Only the car's own number counts there, never the adapter's.
- **Battery blocks**: no limit is known (battery-history.md), so only the car's own past counts.
- **Temperatures** of the hybrid battery, the inverter, and the motors: the app's guesses.
- **Inverter water pump** (7E2 `2175`): OBDb's layout for the Prius v, plausible on this car. It has to turn while the car is READY.
- **Self-checks** (readiness): SAE's bits in `7E0 0101`. `7E0 2106` starts with the same four bytes, so older drives have them too.

## Left out, and why

- **Oil pressure switch**: OBDb has it in `7C0 2112` for the Prius v. This car's answer is laid out differently, so that bit can't be trusted. Another bit there goes on when the engine stops, as such a switch would, but nobody has proved it.
- **Permanent codes** (service 0A): the catalog's checker doesn't allow the service, and they're an American rule. The page has stored and pending ones.
- **Oil temperature** and **valve timing**: the car lists neither the value nor the test.
- **Resistance worked out from voltage and current**: the two come seconds apart, and the result jumped by a factor of two from drive to drive.
