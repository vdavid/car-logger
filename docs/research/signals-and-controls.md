# What the car can tell over OBD-II

Researched 2026-12-28 from public sources only. Nothing here was tried on this car except where it says so. What's known from the car itself is in [catalog/CLAUDE.md](../../catalog/CLAUDE.md).

## Summary

**Add right away, by request (services 21, 01), after one parked probe each:**

- **Energy flow**: motor and generator speed and torque, real engine torque, battery power limits. Enough for an EV, engine, charging, and regeneration display.
- **Temperatures**: inverter, both motors, boost converter, inverter coolant, three battery sensors, battery intake air, catalyst. Battery fan too.
- **Brakes**: regeneration requested and delivered in Nm, friction brake pressure sensor, brake light switch, parking brake, steering angle, wheel speeds, G forces.
- **Climate, read-only**: cabin temperature, fan level, compressor speed and watts. Set temperature is less sure on a European car.
- **Fuel used**: injected volume times rpm.

**Needs one listening session (15 minutes parked, plus a drive):** doors, tailgate, locks, driver belt, parking brake, lights, turn signals, hazards, gear, dashboard warning lamps, instant fuel use, range, and climate buttons.

- One filter catches nearly all of it: `ATCF600` with `ATCM7C0` (IDs 0x600 to 0x63F). Our gate already allows both.
- The best find is `toyota_2017_ref_pt.dbc` in opendbc. It names every bit of these frames, and its page numbers match a real capture from a 2010 Prius. That capture also decodes to a plausible **odometer in 0x611**.

**Needs other hardware:** reliable fast listening while also polling (an OBDLink or vLinker class adapter, or an ESP32 with a CAN transceiver).

**Not found anywhere for this platform:** hood, seat heating state, passenger weight sensor as a value, and wipers.

**Safety display: don't build a live warning.** The warning state probably is on the bus. Through this adapter and a phone it arrives after the car's own beep and flash, and a second screen pulls eyes off the road in the worst second. A log entry afterwards ("braking assist triggered at 14:32") is a good feature.

**Controls: left out.** See section 3.

**Camera and radar**: this car probably has the camera and **radar** version of Toyota Safety Sense. The laser version came without adaptive cruise control. See "Safety systems".

## How to read this

- **Bytes** count from 0, after the service and PID echo for requests, from the first data byte for broadcasts. `b7` is the top bit.
- **Seen**: a recording or test exists from the third-generation family (Prius v, Prius 2010–2015, Auris hybrid, CT 200h).
- **Other Toyota**: documented on another Toyota, or in a general Toyota file.
- **Guess**: my reading of a name or a pattern.
- Confidence is for *this* car: high, medium, or low. "High" still means a parked probe first. Nothing is `verified`.
- Request evidence comes from OBDb's `command_support.yaml` files. "PV" is Prius v (2012, 2014, 2015), "AU" is Auris (2015, 2017, 2018). The Auris recordings weigh more than before, because this car answers `2128` as they do and as no Prius v does.

## 1a. Data by request

### Energy flow (7E2 is the hybrid ECU)

Seen on PV 2012 and mostly on AU 2018. The 2014 and 2015 Prius v files don't list these as refused; they weren't covered. Formulas agree between OBDb, vincent1449p's sheet, and ScanGauge unless noted.

- **7E2 `2162`, motor (MG2)**: byte 0 temperature (−40 °C), bytes 3–4 speed (raw − 32768 rpm). High.
- **7E2 `2161`, generator (MG1)**: same layout. High. Not in the AU 2018 list.
- **7E2 `2168`, motor torque**: bytes 0–1 requested, 2–3 delivered, raw / 8 − 4096 Nm. High. PV 2012 recordings run from −77 to over 95 Nm.
- **7E2 `2167`, generator torque**: same layout. High.
- **Motor power** = Nm × rpm / 9549, in kW. Speed and torque come in two requests, so they're never from the same instant. Fine for a flow animation, rough for numbers.
- **7E0 `2149`, engine**: bytes 3–4 actual torque (raw − 32768 Nm), byte 2 target speed (× 25 rpm), bytes 0–1 requested, raw / 4. Vincent's sheet calls it kW with a maximum of 73, which is this engine's rated power, so treat it as requested power. High for torque. Bits in byte 11 say "warm-up requested" (0x40) and similar.
- **Engine power** = actual torque × rpm / 9549.
- **7E2 `2198`**: bytes 0–1 battery current (raw / 100 − 327.68 A), byte 2 charge limit and byte 3 discharge limit (raw / 2 − 64 kW), bytes 5–7 charge at start, highest, and lowest (/ 2 %). High on PV, medium here: not in the AU list.
- **7E2 `2174`**: bytes 5–6 battery voltage before boost, 7–8 after boost (/ 2 V). High.
- **7E2 `2181`**: every block voltage (× 79.99 / 65535), three to five frames. With eight blocks instead of 14, everything after the blocks may sit elsewhere. Medium.

Modes for the display, from the above: engine off and motor torque positive is EV; engine turning and actual torque above zero is driving on gas; battery current negative is charging; motor torque negative while moving is regeneration.

### Temperatures and fan

- **7E2 `2170` byte 0**: inverter, generator side (−40). **7E2 `2171` byte 0**: inverter, motor side. High.
- **7E2 `2174` bytes 0 and 1**: boost converter upper and lower (−40). High.
- **7E2 `2175`**: byte 3 inverter coolant (−40), bytes 1–2 pump rpm, byte 0 bit 0x10 pump running. High.
- **7E2 `2187`**: bytes 0–1 battery intake air, 2–3, 4–5, and 6–7 battery sensors, raw × 255.9 / 65535 − 50 °C. High. Sensor count may differ on lithium.
- **7E2 `218E`**: byte 0 battery fan (/ 2 %), byte 1 bit 0x80 fan relay. High.
- **7E0 `2105`, catalyst**: raw / 10 − 40 °C. ⚠️ Layout depends on the car:
  - Prius v sends six bytes; bytes 2–3 and 4–5 are the two temperatures.
  - The Aurises send four bytes. OBDb still reads bytes 2–3 as the first sensor there. The recordings (`0F0A08FD`, `1A061627`) read better as bytes 0–1 and 2–3: 345 and 190 °C, 626 and 527 °C. That's my guess.
  - Decode by length, and expect four bytes here.
- **7E0 `2101`** (25 bytes, seen on every car): intake air byte 6 (−40), air flow bytes 3–4 (/ 100 g/s), coolant byte 8 (−40), rpm 9–10 (/ 4), speed 11. High.

### Brakes, steering, motion (7B0 is the brake ECU)

Seen on all three Prius v and on AU 2015 and 2018. The best-supported group here.

- **7B0 `2148`**: bytes 0–1 regeneration requested, 2–3 delivered, Nm. ScanGauge gives a range of about 0 to 720. High.
- **7B0 `2107`**: friction brake pressure sensor, raw / 51 V. No public formula to bar. Good for "friction brakes working" above its resting value. High for the voltage.
- **7B0 `2158`**: bit 0x80 regeneration cooperating. High.
- **7B0 `2141`**: pedal force. ScanGauge lists it, OBDb doesn't, and I couldn't turn its formula into units with certainty. Low.
- **7B0 `211F`**: 0x80 brake light switch, 0x40 parking brake. High: recordings show all four combinations.
- **7B0 `2147`**: byte 0 sideways and byte 1 forward G (signed, / 50 g), byte 2 yaw (− 128 °/s), bytes 3–4 steering angle (raw / 10 − 3276.8°). High. Recordings go from −580 to +579°. Also on AU 2017.
- **7B0 `2103`**: wheel speeds FR, FL, RR, RL, one byte each, × 1.28 km/h. High.
- **7B0 `213D`**: warning lamps: 0x80 ABS, 0x40 brake, 0x20 slip, 0x10 buzzer. High.
- **7B0 `215A` and `215F`**: traction, stability, ABS, and brake assist actually working, per wheel. High. This is the safe source for a "what just happened" log.
- **7D0 `2162`** bit 0x02: parking brake as the media unit sees it. Skip; `211F` is better.

### Climate (7C4)

- **7C4 `2121`**: cabin, raw / 4 − 6.5 °C. High (PV and AU).
- **7C4 `2122`** outside, raw × 0.35 − 23.3. High.
- **7C4 `213C`**: fan level, 0 to 31. High.
- **7C4 `2149`**: compressor rpm, two bytes. High.
- **7E2 `217D` byte 2**: A/C power, × 50 W. High.
- **7C4 `2129`**: driver's set temperature, raw / 2 + 17.5 °C from vincent1449p's sheet. OBDb has no scale for it. Prius v answers; AU 2015 and 2018 **refuse**. Medium to low.

### Dashboard ECU (7C0)

- **`2129`, fuel, raw / 2 liters. Try again.** All three Prius v and all three Aurises answered, so one `NO DATA` is far more likely the adapter than the car.
  - Ask `2113` (12 V, / 10) and `2121` (speed) on 7C0 in the same session. If those are silent too, the clone or its filter is the problem.
  - Five of the six cars also have a recorded `00`, so drop zeros.
- **`2112`**: byte 1 bit 0x80 passenger belt lamp or buckle, byte 4 bit 0x10 oil pressure. Length runs from five to seven bytes between cars. The oil bit changes in the 2015 Prius v recordings; the belt bit never changes in any. Low.
- **`2141`**: "distance since oil change", raw × 160.9 km. Prius v answers, AU 2015 and 2018 refuse. Low. A service log kept by hand is the better source.
- **`21A7`, `21AC`**: seat belt and reverse beep settings. High, reads only.

### Belts and passenger seat

- **780 `2104`** (airbag ECU): four bytes, seen on every Prius v as `02020101`, `02020102`, `02030102`, or `04040202`. OBDb decodes only the last byte, as "right buckle" 1 or 2, and lists the left one past the end of the answer. AU 2015 and 2018 **refuse** it. Medium to low that it answers, and the meaning is open.
  - Worth one parked test: driver and passenger, belt on and off, seat empty and occupied. If an occupancy value exists by request, it's in bytes 0–2. That's a guess.

### Cruise, accelerator, gear

- **7E2 `2121`**: byte 0 speed, byte 1 set speed, byte 3 0x80 cruise operating and 0x40 in control, byte 4 buttons (0x10 resume, 0x08 set, 0x04 cancel). Medium: seen on PV 2012 and AU 2018, which may have plain cruise control.
- **7E2 `2101` byte 12**: accelerator, × 100 / 255 %. High. Same answer as in "Faster polling later" in the catalog doc.
- **Gear**: only lever voltages (`2141`). Use the broadcast.

### Fuel used on a trip

- **7E0 `213C`**: bytes 0–1 injected volume for 10 injections, raw × 2.047 / 65535 ml. High that it answers.
- Four cylinders inject twice per turn in total, so liters per hour = volume / 10 × 2 × rpm × 60 / 1000.
- Hybrid Assistant lists injection volume as its method for the Prius+, which backs the approach. Calibrate it once against a full tank. Count only while rpm is above zero.
- The dashboard's own numbers are in broadcasts 0x610, 0x619, and 0x61A, below.

### Tire pressure through the car

- **750, sub-address 2A, `2130`**: five bytes, raw / 58 − 0.5 bar. **`2116`**: temperatures, −40 °C.
- Two European Aurises (2015 and 2018) answered `2130`, one of them `2116` as well. The 2017 Auris and all Prius v refused. Toyota lists a tire pressure warning system on every Prius+ in 2020 (UK).
- It needs `ATCEA2A` and `ATTA2A`, which only exist from ELM327 1.4 up. Zero means no reading.
- It shows sensors registered in the car, so it doesn't help with unregistered ones.

## 1b. Data by listening

**Will we see broadcasts at the port?** Very likely. Someone with a CAN reader saw "everything" on a CT 200h and a third-generation Prius, and only a few messages on a 2019 Prius (fourth generation), whose gateway hides them. Miller and Valasek read both CAN buses of a 2010 Prius on pins 6 and 14. This car was built late, with older electronics, so one listen settles it.

**Why I trust the names.** The capture in PriusChat thread 174184 is from a 2010 Japanese Prius. I decoded it with `toyota_2017_ref_pt.dbc`:

- The first byte of 0x610, 0x611, 0x620, 0x622, 0x624, and 0x638 equals the page number the file gives them (20, 21, 10, 12, 1A, 13).
- 0x611 was `21 80 00 12 00 01 B5 7B`: unit "km", odometer 111,995 km.
- 0x638 byte 2 went from `1E` to `00` when the doors were locked.

### Body and dashboard frames, 0x600 to 0x63F

- **0x620, doors**: byte 5: 0x20 front left, 0x10 front right, 0x08 rear right, 0x04 rear left, **0x02 tailgate**. High. Miller tested the tailgate on a 2010 Prius, and the Toyota file agrees. His rear door values are garbled (0x0C for both).
  - Left and right may mean driver and passenger. Test on this left-hand-drive car.
  - No hood bit in any source.
- **0x620, belt and brake**: byte 7: 0x40 driver unbuckled, 0x80 buckled, 0x10 parking brake. High for unbuckled (opendbc, 2010 Prius). Parking brake is from opendbc's newer file: medium.
- **0x638, locks**: byte 2: 0x10 driver, 0x08 passenger, 0x04 rear right, 0x02 rear left, 0x01 tailgate; set means unlocked. Medium. Byte 4 holds two bits per door named `PWDRD`, `PWDRP`, `PWDRR`, `PWDRL`, which may be the **windows**. Guess.
- **0x622, lights**: byte 3: 0x40 high beam, 0x20 low beam, 0x10 tail lights, 0x08 front fog, 0x04 rear fog. High: Miller's headlight and high beam values match.
- **0x614, turn signals**: byte 3 bits 0x30: 1 left, 2 right, 3 none; 0x08 hazards. High for the signals (opendbc, 2010 Prius).
- **0x611, odometer**: bytes 4–7, km. High.
- **0x610**: byte 2 displayed speed, bytes 5–6 instant fuel use (/ 10), byte 7 top three bits its unit. Medium.
- **0x61A**: bytes 2–3 average speed, 5–6 average fuel use, both / 10. **0x619**: bytes 5–6 range. **0x615**: bytes 4–7 trip B (/ 10). Medium to low.
- **0x613, warning lamps**: byte 2 0x20 washer fluid; byte 3 0x20 engine, 0x10 ABS, 0x08 stability; byte 4 0x20 oil pressure, 0x10 oil level; byte 5 0x08 brake, 0x04 tire; byte 7 0x08 pre-collision. Medium for the frame, and the lamp meanings are my reading of short names.
- **0x63B**: bytes 2–3 trip counter, 4–7 time since start (0.1 s). Medium.

### Driving frames

All seen on a 2010 Prius unless noted.

- **0x127** byte 5 top four bits, gear: 0 P, 1 R, 2 N, 3 D, 4 B. **0x3BC** says the same: byte 1 0x20 P, 0x10 R, 0x08 N; byte 5 0x80 D, 0x02 B. High.
- **0x247, hybrid system indicator**: byte 0: 0x06 park or reverse, 0x08 drive and still, 0x0C using energy, 0x0F charging; byte 1 is the needle. High. This is the dashboard's own eco gauge, ideal for the energy display.
- **0x025** steering angle: signed 12 bits from byte 0 bit 3, × 1.5°. High.
- **0x0AA** wheel speeds FR, FL, RR, RL, two bytes each, × 0.01 − 67.67 km/h. **0x0B4** bytes 5–6 speed, × 0.01 km/h. High.
- **0x1C4** bytes 0–1 engine speed, × 0.78125 rpm (newer Toyotas; Miller has raw − 400). High for the frame, medium for the formula.
- **0x245** byte 2 accelerator, / 2 %. **0x226** brake: byte 4 0x20 pressed, 9-bit pressure and position without units. High.
- **0x1D2** byte 6 top four bits cruise state, 8 is active. **0x1D3** byte 1 0x80 main switch, byte 2 set speed. High.

### Climate frames (other Toyota)

- **0x3B0** byte 1: cabin, raw / 4 − 6.5 °C. The scale is identical to `2121`'s, which is a good sign. Medium.
- **0x382** byte 0 low six bits: set temperature (opendbc). **0x381**: fan level (byte 2 low four bits), auto, A/C, and recirculation indicators. Medium to low.

### Not found

- Hood, wipers, and seat heating. No public request or frame. Heated front seats were only on the higher UK trim, and I found no sign that their switches talk to any bus.
- Passenger weight sensor. 0x3B1 byte 3 has two-bit fields `PODT` and `PBKLAB`, which could be passenger detection and passenger buckle. Guess, and from newer cars.

### How to run the session

1. Parked, READY: `ATCM7C0`, `ATCF600`, listen for 30 seconds without touching anything. Note IDs, how often each comes, and any `BUFFER FULL`.
2. One action at a time, 10 seconds apart: each door, tailgate, hood, locks, belts, each light, both signals, hazards, wipers, each window, seat heating, A/C, set temperature. Compare the whole frame, every ID.
3. Repeat for 0x380 to 0x3FF (climate and gear). The gate refuses `ATCF380` with `ATCM780`: `Filter.ofGroup` finds one that it takes.
4. Then single IDs: 0x127, 0x247, 0x1D2, 0x1D3.

While it listens, the adapter can't poll. In the app that means short turns: a second of listening every so often for slow things like doors and lights.

## 2. Safety systems

### What this car has

- "Safety Sense C" is camera plus laser, without adaptive cruise control. "Safety Sense P" is camera plus radar, with it (Toyota, 2014).
- Toyota's 2020 UK press pack says every Prius+ has Safety Sense with **Adaptive Cruise Control**, standard there since January 2018. So a 2019 car is most likely the radar type. Swedish equipment may differ; a cruise stalk with a distance setting settles it.
- The closest public relative is opendbc's **2017 Prius v with Safety Sense P**: radar at 750 sub-address 0F, camera at 750 sub-address 6D, driving support ECU at 791.

### Is it on the bus?

Probably. Confidence medium: no public capture from a Prius+ exists.

- **0x411**, warnings: byte 0 0x10 is forward collision warning. opendbc reads this one only on newer cars.
- **0x344**: warning, alarm, and braking flags (byte 2 0x04, 0x02, 0x01) in the Toyota reference file. Which of them means "beep now" isn't documented.
- **0x412**: lane departure. **0x489 to 0x48B**: road signs, with speed limit in 0x489 byte 2. A **speed limit on the phone** is the most useful find here, and it doesn't need to be fast.

### Is a phone warning any use? No

- The car's own warning is a beep plus a flash on the display. It fires when the system decides.
- The phone adds the wait for the frame, the clone, Bluetooth, Android, and drawing. I found no measurement for this chain and won't invent one. With polling at our "fast" rate of about a second it's hopeless; with the adapter doing nothing but listening to that ID, the best case is still later than the beep.
- Giving the adapter to that one frame would stop every other reading, all the time, for something that happens a few times a year.
- The connection drops without telling anyone. A display that usually warns teaches you to trust it.
- **Do instead**: log it after the fact, from ABS, stability, and brake assist flags (`215F`, `215A`) and G forces, and show it once parked. A calm lane or speed limit icon is fine if the frames turn up.

## 3. Controls: what we decided, and why

**The app only reads.** People have shown that some things can be controlled through the port on a third-generation Prius. We looked, and left all of it out:

- **The commands that move harmless things and the ones that touch brakes, fuel, and belts are the same kind of command**, sometimes one byte apart. A typo, or one corrupted byte on a cheap Bluetooth adapter, is then a safety problem.
- **Imitating the car's own messages is worse.** The real sender keeps talking, so the receivers get two stories. Owners report warnings that wouldn't go away, and researchers warn of permanent damage.
- **Nobody documents what happens when it goes wrong** on this generation: how long a command holds, what it does while driving, or how an ECU recovers.
- **A cheap adapter often accepts anyone** with a well-known PIN. With a read-only app, a stranger in range learns the coolant temperature. With one that controls things, they'd get those too.
- **The gain is small.** The car has buttons for all of it.
- **Settings the car stores** (beeps, light timers, auto-lock) are better changed once, parked, with a maintained commercial tool.

So `CommandGate` lets reading services through and refuses everything else, and this file leaves out how the controlling works. Please keep it that way in your copy.

**The media unit** answers at 7D0 for diagnosis only. The phone can control its own playback over Bluetooth, no OBD needed.

One warning for reading, too: a third-generation Prius showed hybrid, ABS, and stability warnings whenever one particular cable was connected. Two adapters failed on that car and worked on others, and the cause was never found. If your car does that, unplug the adapter.

## 4. Open source to learn from

Opened on 2026-12-28. "Last" is the last commit or push.

- **[commaai/opendbc](https://github.com/commaai/opendbc)**, MIT, last 2026-12-28. Has what we lack: `toyota_2017_ref_pt.dbc` (all the body and dashboard frames), `toyota_prius_2010_pt.dbc`, `_toyota_2017.dbc`, and support for a 2017 Prius v.
- **OBDb** [Toyota-Prius-v](https://github.com/OBDb/Toyota-Prius-v), [Toyota-Auris](https://github.com/OBDb/Toyota-Auris), [Toyota-Prius](https://github.com/OBDb/Toyota-Prius), [Lexus-CT-200h](https://github.com/OBDb/Lexus-CT-200h), CC BY-SA 4.0, last 2026-12-27 or later. Raw answers from real cars for nearly every request above. Use them as golden test data, and mind the license.
- **[vincent1449p's sheet](https://docs.google.com/spreadsheets/d/1Mmlb-SHATQBuTa_3tORdKQatSbvdIouEdMZcasXJghk)**, no license, last change 2019. Techstream names and scales, including the set temperature. Its third tab holds commands that write: never import it.
- **[ScanGauge](https://www.scangauge.com/support/x-gauge-commands/prius/)**, a published list, no license. A second source for the hybrid values.
- **[Miller and Valasek, 2013](https://testerpresent.com.au/DiagInfo/Adventures%20In%20Automotive%20Networks.pdf)**, with [code](https://github.com/andrewraharjo/CAN-Bus-Hack_Prius_Focus) (MIT, last 2016). A 2010 Prius taken apart: ECU map and broadcasts.
- **[brlumen/ddb2cat](https://github.com/brlumen/ddb2cat)**, MIT, last 2026-10-13. Turns a Techstream install's own database into a list of requests, bits, and labels for one car. **The best next step for belts, seat, windows, and wipers** for anyone with a legitimate copy of Techstream. Its behind-the-gateway part (750) is untested by its author.
- **[srktk/prius-obd](https://github.com/srktk/prius-obd)**, no license, last 2026-11-30. A web dashboard for the third generation, standard values only. We're ahead of it.
- **[drdnar/PriusMonitor](https://github.com/drdnar/PriusMonitor)**, no license, last 2021. Listens to broadcasts. Its IDs look like the second generation's, so don't copy them.
- **[Hybrid Assistant](http://hybridassistant.blogspot.com/p/cars.html)**, free, closed source. Lists the Prius+ with injection volume, engine power, battery power, braking, battery temperature, and fan, so all of these are readable on the platform. Its [adapter page](http://hybridassistant.blogspot.com/p/obd.html) recommends OBDLink or vLinker and calls generic clones slow or unreliable.

Pages used for single facts:

- [Broadcast capture, 2010 Prius](https://priuschat.com/threads/door-lock-code-via-can.174184/), [warnings from a bad cable](https://priuschat.com/threads/problem-while-obd-connection.151343/), [what the port shows per generation](https://priuschat.com/threads/read-data-from-canbus.227023/), [passive messages](https://priuschat.com/threads/passive-can-messages.116038/) (has an attached DBC file I didn't open).
- [Prius+ press pack, 2020](https://media.toyota.co.uk/wp-content/uploads/sites/5/2021/03/1599224530200312MPriusfullreleaseWLTP.pdf), [Safety Sense C and P](https://global.toyota/en/detail/4228443), [Alphard broadcasts](https://www.ryojun.net/blog/2021/09/29/obd-ii-toyota-can%E3%82%A2%E3%83%AB%E3%83%95%E3%82%A1%E3%83%BC%E3%83%8930%E7%B3%BB/), [clone test](https://priusapp.com/obd.html), [ELM327 commands by version](https://cdn.sparkfun.com/assets/4/e/5/0/2/ELM327_AT_Commands.pdf).

## Open questions, in the order I'd test them

1. Do 0x600 to 0x63F show up at all?
2. Is 7C0 silent for `2113` too, or only for fuel?
3. Do 7E2 `2161`, `2162`, `2167`, `2168`, `2170`, `2171`, `2174`, `2175`, `2187`, `218E`, and `2198` answer?
4. Does 7B0 answer? If so, all of its list most likely does.
5. Do 780 `2104` and 7C4 `2129` answer, or does the car refuse them as the Aurises do?
6. With the adaptive cruise question settled: are 0x411 and 0x489 there?
