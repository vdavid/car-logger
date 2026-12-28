# Tire pressures in the app

Researched 2026-12-28 from public sources. Nothing here has been tried on our car.

How sure each claim is:

- **[this part]**: confirmed for the PMV-C010 or for a Prius Plus like ours.
- **[relative]**: confirmed for a related sensor or car.
- **[guess]**: reasoning, not evidence.

## The short version

- **The car can probably tell us the pressures over OBD.** A 2019 Prius+ owner's screenshot of the Carista app shows live pressures and sensor IDs. Try this first: it's free and read-only.
- **The summer sensors are probably the wrong radio band.** The PMV-C010 is a 315 MHz part, and the European Prius+ uses 433 MHz. If ours are 315 MHz, the car can't hear them, and registering their IDs won't help.
- **The car can hold two wheel sets** (confirmed on another 2019 Prius+). Three quick presses of the tire pressure button switch between them.
- **Find out the summer sensors' frequency before paying anyone to register them.**

## 1. Can the phone receive the sensors directly?

No. The Pixel has no radio for 315 or 433 MHz, so it needs extra hardware. It can hear Bluetooth sensors, but these aren't.

### The PMV-C010's radio

- **Frequency, 314.98 MHz [this part]**: FCC filing `PAXPMVC010`, Pacific Industrial, 2010-04-07. That's its only frequency. Sellers list it as 315 MHz too (42607-06020, 42607-30060, 42607-52020).
- **The European Prius+ is 433 MHz [this part, from sellers]**: electronicx.de lists 433 MHz for every ZVW40/41 year, replacing 42607-02020, -02021, -02030, and -02031. The matching Pacific sensor is the PMV-C210.
- **Our photo fits 315 MHz [guess]**: the sensors carry a Chinese radio approval (CMIIT) and what looks like a Japanese one. No CE mark is visible.
- **What speaks against it**:
  - One seller's table has a 433 MHz row naming the PMV-C010 (qqrdajin.com, Prius Prime 2016–2018).
  - A UK 433 MHz decoder prints "PMV-C010" as its sensor type (`JSMSolns/TPMS_Toyota_UK_Decoder`, `src/ToyotaRead.h`).
  - Ours came from AliExpress, so the label may not match what's inside.
- **The order names part 42607-06020** (order email, 2024-08-26), which sellers list as 315 MHz. **The listing itself says 315 MHz** (David checked it, 2026-12-28), and lists US, Chinese, and Japanese cars. So ours are 315 MHz.
- **Modulation**: not found for this part. The FCC test report exists, but its PDF wouldn't download. The PMV-C210 and PMV-107J both use FSK **[relative]**.

### How often it sends

Nothing found for the PMV-C010 itself. From relatives:

- **PMV-C210, parked**: every 92–97 seconds, lying on a desk with no wake-up. About 30 fast repeats when the pressure drops quickly.
- **PMV-107J**: every 60 seconds.
- **Rolling**: no measurement found.
- **Wake-up**: mixed. One Avensis owner's AliExpress PMV-C210s stayed silent until after a tire shop's tool and about five minutes of driving. Treat a silent parked sensor as "asleep or wrong band", not as broken.

## 2. Open decoders

**No open decoder is confirmed for the PMV-C010.** I found no capture from one.

- **rtl_433, `src/devices/tpms_toyota.c`**: for the PMV-C210, seen on an Auris. FSK, 52 µs pulses, 32-bit ID, pressure, temperature, CRC-8. This should read our **winter** sensors if they're PMV-C210 **[relative]**.
- **rtl_433, `src/devices/tpms_pmv107j.c`**: for the 315 MHz PMV-107J. 28-bit ID, pressure, temperature, battery, CRC-8. Based on `xnk/pacific-tpms`.
- **Arduino and ESP32 with CC1101**: `XroMSPb/Arduino_TPMS_Monitor` and copies. The PMV-C210 setting carries the author's note "should also work for PMV-C010??", question marks included.
- **Which one fits ours [guess]**: `tpms_toyota.c` tuned to 315 MHz, because both are Pacific's C series. Try both decoders.

The IDs printed on our sensors have seven hex digits. That doesn't settle it: the PMV-C210 also prints seven and sends an extra `F` in front.

## 3. The options

Prices marked "estimate" are mine. Dollar and euro prices are converted at roughly 10 and 11 kr.

### a. The car's own ECU over OBD (best)

- **Parts**: none. **Price**: 0 kr. **Effort**: a parked test, then a few catalog entries and some new adapter commands.
- **Could fail**: our ELM327 clone may not know the addressing command, or the ECU may want other requests. It only shows the wheel set the car has active, and only sensors on the right band.

### b. USB radio on the phone (good for one test)

- **Parts**: RTL-SDR stick with antenna and a USB-C adapter. **Price**: about 400 kr ($39.95 for the V4 set), plus the adapter.
- **Effort**: low. The Android app "RTL-SDR 433" bundles rtl_433 and needs no root. Its maker says it covers 315 MHz too. Not checked on a Pixel 9.
- **Could fail**: it takes the USB port, drains the battery, and hears neighbors' cars. Fine as a test, annoying every day.

### c. Receiver in the car, passing readings on over Bluetooth

- **Parts**: ESP32, CC1101 module, antenna, 12 V supply. **Price**: 200–400 kr (estimate). **Effort**: one or two weekends, plus a Bluetooth reader in the app.
- **An open project targets exactly our summer sensor**: `yevdev/toyo-lex-esp32-tpms` (ESP32 and CC1101, 315 MHz, names FCC ID `PAXPMVC010`). `adamrunner/esp32-4runner-tpms` does the same for a 4Runner with decoders from rtl_433. Neither has been tried here.
- **Works for both sets** without registering anything, since we know or can learn the IDs.
- **Could fail**: summer and winter sensors are probably on different bands, so it has to retune or use two radios. The antenna suits one band. It also needs power without draining the 12 V battery.
- **The warning light keeps blinking in summer.**

### d. Receiver at home

- **Parts**: RTL-SDR on the Raspberry Pi 4, rtl_433, MQTT into Home Assistant. **Price**: about 400 kr. **Effort**: an evening.
- **Could fail**: range from the parking spot, sleeping sensors, and one stick covers one band at a time. No readings on the road.
- **The warning light keeps blinking in summer.**

### e. Bluetooth valve caps

- **Parts**: four caps per set, or move them at each swap. **Price**: 200–400 kr for four (estimate). **Effort**: an evening, since the Pixel hears them directly.
- **The format is decoded for common types**: `andi38/TPMS` documents the "BR" type (service `0x27A5`: status, battery, temperature, pressure, checksum). `ra6070/BLE-TPMS`, `bkbilly/tpms_ble`, and `8bitmcu/ESPHome_BLE_TPMS` cover others.
- **Could fail**: several look-alike versions with different formats, so buy one a repo names. Listed accuracy is around ±3 psi (0.2 bar). They can leak, get stolen, or seize onto the valve.
- **The warning light keeps blinking in summer.**

## 4. The car's own tire pressure ECU

### Address and reads

The best candidate is CAN header `750`, sub-address `2A`, answers from `758`.

- **`2130`**: pressures, one byte per sensor, bar = raw / 58 − 0.5
- **`2116`**: temperatures, one byte per sensor, °C = raw − 40
- **`2115`**: pressures again. OBDb calls it "set 2", but has no recorded answer behind that name

**Evidence for and against**:

- **For [relative]**: OBDb has real answers from a 2015 Auris (`2116`, `2130`) and a 2018 Auris (`2130`). For example, `7582A100761309B9B9B` then `7582A219A…` is 2.17, 2.17, 2.17, and 2.16 bar.
- **For [this part]**: Carista reads live pressures and IDs on a 2019 Prius+ through an OBDLink LX (priusfreunde.de). It doesn't say which requests it sends.
- **For, cheap adapters [relative]**: a forum member with a 2016 Prius+ got the Tire Assistant app working through a "cheap China ELM v1.5". The post doesn't name the car.
- **Against [relative]**: the 2012, 2014, and 2015 Prius v all refused these requests in OBDb. Tire Assistant lists the 2013 Prius+ as not working.
- **My reading [guess]**: the ECU changed with the facelift around November 2014, when Europe required tire pressure monitoring. A 2019 car would have the new one.

The answers list sensors in the order they were registered. The car doesn't know which wheel is where.

### Reading the registered IDs

- It's possible **[this part]**: Carista shows them on a 2019 Prius+.
- The request isn't public. The only lead is `2110`–`2113`, from a Lexus owner on the older K-line wiring. Unconfirmed.
- **A way to learn it**: turn on Android's Bluetooth HCI log, let Carista read the IDs once, then look at what it sent. That gives us the exact reads for this car, as long as nobody saves anything in Carista.

### The parked test

Ignition on, winter wheels on, and wait a minute or more, since values arrive slowly after start.

```
ATSP6
ATSH750
ATCRA758
ATCEA2A
ATFCSH750
ATFCSD2A300000
ATFCSM1
2130
2116
2115
ATCEA
ATFCSM0
ATAR
```

- `ATCEA2A` is the likely sticking point. A `?` means the clone lacks it. An OBDLink adapter is the fallback.
- `CommandGate` refuses `ATCEA`, and only allows flow control data starting with `30`. Both need a narrow exception for `2A`.
- If CAN stays silent, the ECU may be on K-line, where ScanGauge uses `82 2A F0` with `2138` and `2162`. Many clones do K-line badly.
- ❌ Reads only, service 21. Don't guess at other services on `750`: the body ECU shares that address.

### One wheel set or two?

**Two [this part]**, though undocumented:

- A 2019 Prius+ owner registered a second set with Techstream. Three quick presses of the button in the driver's footwell then switched sets, and Techstream showed the second set's IDs.
- A 2016 Prius+ owner reports two sets as well. One facelift owner says theirs has one, going by their dealer.
- **The car won't switch to an empty second set.** The presses do nothing until IDs are stored there.
- Holding the button is a different function: it stores the current pressures as the target.

### Registering IDs without Techstream

It writes the IDs into the ECU over OBD. The write request isn't public.

- **Carista app [this part]**: a Prius+ owner replaced their IDs with it. Pro costs $19.99 a month or $59.99 a year.
  - **The catch**: it only edits the active set. The 2019 owner couldn't add a second set with it, because the car wouldn't switch to the empty one.
  - Used on ours with the winter set active, it would **overwrite the winter IDs**.
  - Its FAQ lists generic ELM327 v1.4 adapters on Android. Ours claims v2.1, so support is unclear.
- **Workshop tools**: the Autel TS508 registers over OBD and costs 5,990–7,013 kr in Sweden. Too much for one car. Check that it can fill set 2 on a Prius+.
- **Our Mini VCI cable is doubtful**: a Prius+ owner and a tool seller both say it can't register sensors on a Prius. The 2019 owner used a VXDIAG VCX Nano. Mini VCI cables have worked on an Avensis and a Sienna.

**Could our adapter do it?** Possibly, since Carista does it through ELM-type adapters. I'd leave it out of the app. The app is read-only on purpose, the request is unknown, and we'd use it once.

**The risk** is modest: overwritten winter IDs, or a failed registration that leaves the light on. Write down the winter IDs first.

**What a tire shop charges**:

- 249 kr for programming to the car, at one of three shops sampled in October 2026 (gummiverkstad.se)
- 500 kr for OBD programming with a tire change, at Skanstulls Däck in Stockholm
- 125 kr for a status check of four sensors, same shop
- 750 kr per sensor, fitted and programmed with new tires, same shop. Programming into the car is extra.
- 200–300 kr per wheel for taking the tire off, refitting, and balancing

## 5. Recommendation

Use the car's own ECU for both sets, and get the summer wheels onto the right band.

1. **Now, on the winter wheels**: run the parked test. If `2130` answers, winter pressures can go on the screen right away.
2. **Before spring**: find out the summer sensors' frequency. Cheapest first:
   - Look at the AliExpress order for "315" or "433".
   - Ask a tire shop to read them with their tool. An Avensis owner's shop could see the frequency.
   - Listen with an RTL-SDR on 314.98 and 433.92 MHz.
3. **If they're 433 MHz**: have a shop register them as the **second** set. About 250–500 kr, once.
4. **If they're 315 MHz**: replace them with 433 MHz sensors made for the Prius+, and have the shop register those as the second set.
   - Roughly 1,900–2,500 kr with a set of four from electronicx.de (74.89 €) and a shop doing the rest.
   - About 3,500 kr if Skanstulls Däck does everything, going by its list prices.
5. **At each swap after that**: press the button three times, drive a few kilometers, and set the pressures. The light stays off, and the app follows the active set.

**Tell the shop**: "Register these as set 2, and don't overwrite set 1." Forum members report dealers overwriting the first set.

**Cloning the winter IDs** into the new summer sensors would skip the button too. One 2019 Prius+ owner did it and gets false warnings, because the car also hears the stored wheels from dozens of meters away. It only makes sense if the spare set is stored far from the car.

**If the ECU won't answer**: try an OBDLink adapter first. After that, Bluetooth valve caps are the least work, and the ESP32 receiver is the tidier build.

## Still open

- Which band our four summer sensors really use
- Whether our clone accepts `ATCEA2A`
- Whether `2130` works on a facelift Prius+, and what `2115` holds
- The request that returns the registered IDs

## Sources

- FCC filing: fccid.io/PAXPMVC010, fccinsights.com/pacific-industrial-company-ltd/PAXPMVC010
- Sensor for this car: electronicx.de/RDKS/Toyota/Prius-Plus
- Decoders: github.com/merbanan/rtl_433 (issues 706 and 821), github.com/xnk/pacific-tpms
- PMV-C210 timing: forum.rav4driversclub.com/thread/74
- Prius+ owners, priusfreunde.de: threads 679543 (Carista, then Techstream), 792547 (switching sets, screenshot), 465709 (two sets), 446967 (Tire Assistant)
- Auris, two sets: toyotaownersclub.com topic 170906. Avensis with AliExpress sensors: topic 206494
- OBD reads: OBDb `Toyota-Auris`, `Toyota-Prius-v`, `Toyota-Prius` (CC BY-SA 4.0), scangauge.com Toyota TPMS page, clublexus.com thread 885827
- Tire Assistant car list: tireassistant.blogspot.com/p/faq.html
- Mini VCI doubt: blog.obdii365.com, 2024-03-13
- Carista: carista.com supported cars, pulscar.io/blog/carista-review (prices and adapters, 2026-12-25)
- Valve caps: github.com/andi38/TPMS
- Swedish prices: gummiverkstad.se, skanstullsdack.se, prylteknik.se, mellab.se
