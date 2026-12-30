# First parked session

Stand still, in P, parking brake on, outdoors (the engine will start by itself). Read-only throughout: only what's listed here.
Write down every raw answer, refusals included, and the dashboard value next to it. Keep the log out of git: it can hold the VIN.

How to read answers: headers on, spaces off. `7E8` answers `7E0`, `7EA` answers `7E2`, `7C8` answers `7C0`. An answer repeats the request with 40 added to
the service. `7F2112` and `7F2111` mean the ECU doesn't have it. `NO DATA` means nobody answered: try twice before believing it.

## 1. Adapter

1. `ATZ`, then `ATI`: `ELM327 v1.5` or `v2.1`. The version proves nothing on a clone.
2. `ATE0`, `ATL0`, `ATS0`, `ATH1`, `ATCAF1`: `OK` each time. A `?` means the clone doesn't know the command. Stop if it's `ATCAF1`.
3. `ATRV`: about 12 V with the car off, 13.5 to 15 V in READY.
4. `ATSP6` (CAN, 11-bit, 500 kbit/s), car in READY, then `ATSH7E0` and `0100`: `7E8064100` and four bytes.
5. `ATDPN`: `6`, or `A6` if the adapter found it by itself.

## 2. What the car says it supports

Each answer is four bytes. The first bit is the next PID, and the last bit says the next mask exists. Skip a mask the previous one doesn't announce.

1. `ATSH7E0`: `0100`, `0120`, `0140`, `0160`, `0180`, `01A0`.
   - `0100`: 04 is 0x10 and 05 is 0x08 in byte 0; 0C is 0x10 and 0D is 0x08 in byte 1.
   - `0120`: 31 is 0x80 in byte 2.
   - `0140`: 42 is 0x40 in byte 0.
   - `01A0`: **A6, the standard odometer, is 0x04 in byte 0.** Most likely missing.
2. `ATSH7E2`: `0100`, `0120`, `0140`. 46 is 0x04 in byte 0, and 5B is 0x20 in byte 3.
3. `2100`, `2120`, `2140`, `2160`, `2180` to `7E0` and then `7E2`. Toyota seems to use the same mask layout here. If so, 28 is 0x01 in byte 0 of the `2120` answer from `7E0`.

## 3. Odometer

Write down the dashboard's total km first (ODO, not trip A or B).

1. `ATSH7E0`, `2128`. Expect `7E8056128` and three bytes: hex to decimal is km. For example, `05CCDB` is 380,123.
   - Within 1 km of the dashboard: good. Off by a factor of 1.609: it's miles. Anything else: it isn't the odometer.
   - `7F2112`: this car refuses it, as the Prius v does. Go on with 2 and 3.
2. Only if section 2 showed A6: `01A6`. Expect `7E80641A6` and four bytes, in 0.1 km.
3. `0131`: `7E8044131` and two bytes, km since codes were cleared. Note it with the dashboard reading, whatever happened above.
4. After a drive of at least 5 km, park and repeat 1 to 3. All must rise as much as the dashboard, give or take 1 km. Only then is `odometer_km` `verified`.

## 4. Standard values

- `ATSH7E0`, `010D`: `7E803410D00`, 0 km/h.
- `010C`: `7E804410C0000` with the engine off, about 1,000 to 1,300 rpm (`0FA0` to `1450`) when it runs.
- `0104`: 0 with the engine off.
- `0105`: coolant, raw minus 40. Close to the outside temperature after a night's rest, 80 to 95 °C when warm.
- `0142`: raw / 1000, within 0.3 V of `ATRV`.
- `0101`: first byte `00` with no check engine light. 0x80 is the light, the rest is the number of codes.
- `ATSH7E2`, `0146`: raw minus 40, within 3 °C of the dashboard.
- `015B`: raw * 100 / 255, usually 40 to 80. The bars on the energy screen should agree.

## 5. Toyota values

1. **Fuel**: `ATSH7C0`, `2129`. Expect `7C8036129` and one byte, half liters. Compare with the bars, and best of all right after filling up: 84 to 92. Ask again after 30 seconds, since it settles.
2. **Battery blocks**: `ATSH7E2`, `2192`. Expect a three-frame answer, `7EA10116192…`. Bytes 0–1 and 3–4 are the weakest and strongest block (raw * 79.99 / 65535), and byte 6 is the number of blocks.
   - Likely here: 8 blocks of 24 to 28 V. A NiMH car has 14 of 14 to 16 V. Blocks times volts should come to 190 to 235 V.
   - Anything else: also ask `2181`, which lists every block, and write down the whole answer.
3. **Battery current, and its sign**: `218A`. Expect `7EA04618A` and two bytes: raw / 100 − 327.68.
   - READY, in P, engine off, lights and rear defroster on: a few amps are leaving the battery. It should be **positive**, about 1 to 10 A.
   - Engine running in P with a low battery: it's charging, so **negative**, about −5 to −30 A.
   - Signs the other way round: flip them as `CLAUDE.md` says. Always 0: use `2198` (first two bytes, same scale).
   - Ask `015B` before and after a few minutes: falling charge must go with positive current.
4. **Everything at once**: `2101` to `7E2`, a four-frame answer. Compare with section 4, byte layout in `CLAUDE.md`. It could speed up polling a lot.

## 6. Doors and gear

Use `scripts/car.sh "LISTEN 620 10000"`, which sets the filter, listens, and restores everything. `ATMA` by hand is refused.

`LISTEN` picks a filter that stays harmless if characters get lost, and shows only the ID it was asked for.

1. `LISTEN 620`. Expect lines of eight bytes (how often is unknown). Any character stops it. `BUFFER FULL` means the filter didn't take.
   - Open and close one door at a time, all five and the hood, 10 seconds apart, and write down which bit of which byte changed. Expected in byte 5: front left 0x20, front right 0x10, rear right 0x08, rear left 0x04.
   - No lines at all: a gateway hides the broadcasts from the port. Then only the body ECU is left.
2. `LISTEN 4A5`: the same round, mostly for the tailgate.
3. `LISTEN 127`: foot on the brake, go through P, R, N, D, B. Expected in byte 5, high four bits: 0, 1, 2, 3, 4.
4. `LISTEN 611`: bytes 4–7 should be the dashboard's odometer.
5. `ATAR` to get normal answers back, then repeat `0100` to make sure.

❌ Never send anything starting with 04, 10, 14, 2E, 2F, 30, 31, or 3B, to any address. At the body ECU, 30 moves locks and windows.
