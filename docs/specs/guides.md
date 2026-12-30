# Guides: how to do a maintenance task

Each maintenance task on Service gets a page: what it is, what you need, and steps to tick off, with the 3D car showing where. Built for someone with dirty hands under a car.

The data and its tests are in `ui/src/guides/`. The screens are in `ui/src/guide/`. The parts in the 3D car are listed in [guides-3d-parts.md](guides-3d-parts.md).

## Data

- **One file per guide**, collected in `index.ts`. `types.ts` is the format, and TypeScript checks every part, source, and side by name.
- **Matched by the CRM's name** with `guideFor(item.name)`: `items` has the current name first, then others it had or could get. No match: the page shows the dates and the owner's notes, if there are any.
- **`kind`**: `job`, `check`, or `shop` (someone else does it: `lists` to ask for, check, and bring, no steps).
- **A step is one action** in one or two short sentences. `detail` is for whoever wants more. `torque` and `expect` (good, otherwise) get their own place on the screen, since they're what you come back to look up. `warn` stands above the action. `guide` leads to another guide.
- **A round** repeats steps as a whole: all of them for cylinder 1, then for cylinder 2. Its views are told from the first place (the front left wheel, the left rear brake), and the screen turns them to the place of each turn.
- **`view` is whole by itself**: what's off, open, and raised is said in every step, so the picture is right wherever you enter. `highlight` is lit and named, `ghost` is see-through, `near` fills the picture, and `move` shows a direction. A step without a view keeps the last picture.
- **Sources**: every number cites one, by id (`rm-oil`) or page (`om-eu#404`). `this-car` means tried on the car, and is only good for what fits (a socket), never for a torque, an amount, or a limit. `label-tires`, `label-ac`, and `parts-catalog` (by the chassis number) are about this very car too, and good for amounts.
- **`lookUp`** says openly what no good source told. **Never fill a gap from memory.**
- `minutes` are our estimates, and the page should say "about".

## Which source counts

1. The European owner's manual of the facelift (OM47B79E, 2017), for the seven-seater: its hybrid battery is lithium, between the front seats, with a vent under the right front seat. Page numbers are the PDF's. Older editions differ in values (tire pressure, 12 V, brake fluid, bulbs), so don't use them.
2. Toyota's repair manual for the American Prius v 2012: same engine, transaxle, and body. **Not the same brakes, and another battery in another place.** See “American numbers” below.
3. The repair manual for the Prius 2019, for the screw-on oil filter. This car has that one, 90915-10009, by the parts catalog. The American Prius v has an insert in a plastic cap. The screw-on filter's torque isn't confirmed for this car, so the filter's own print counts.
4. A parts maker, for its part.
5. Owners' sites, only where Toyota gives no number and the check is still worth doing (the 12 V readings on the car's display). The step's text says that they're from there. Never for a torque, a fluid, or anything that can hurt someone.

**About this very car**: 2.5 bar front and rear, up to a full load of seven, with 205/60R16 92V (tire label). Exhaust heat recovery, so 6.9 l of engine coolant and not 6.5. The cabin filter is behind the lower of two glove boxes. The A/C has R-1234yf.

The maintenance schedule is only known for the US, and each interval says so.

## American numbers

The front disc's limit once came from the American manual: 22 mm, for a disc that's worn out at 25. So **a number that only an American document gives needs one of two things**, and a test checks it:

- **A reason why it holds here**, in `american-numbers.ts`: mostly the same part number in both markets. This car's come from the catalog in `prius-v-model` (`go run ./cmd/parts query`), the American ones from Toyota dealers' shops there.
- **Or the text says that it's American**, and what isn't known.

What a comparison of part numbers gave:

- **The same**: the transaxle (30900-47130) with its plugs, the oil drain plug (90341-12012), the ignition coils (90919-02258), the cowl's metal, the wiper motor and rods (from 2014), the rear disc (42431-47080), the parking brake's adjuster (47405-30040).
- **Front brakes differ**: the disc is 43512-42050 here, 296 × 28 mm (Toyota UK), 25 mm at the least (Brembo, Valeo, Febi, Meyle, and more). The American one is 275 × 25 mm. The pads are 04465-42180 here and 04465-42200 there.
- **Rear brakes changed in December 2018, and this car was built after that**: caliper 47850-47170, bracket 47821-47160, pins 47814-47160, and pads 04466-47140, which the American Prius v never had. The hydrogen Mirai of 2019 and 2020 has the same caliper, bracket, and pins, so its repair manual would settle the torques.
- **Bracket to axle, 72 Nm: likely right.** The bolt, 90105-10576, is the same on the American car, on this one before and after the change, and on the Mirai.
- **Caliper to pins, 27 Nm: not confirmed.** The bolt here is 90105-08164, before and after the change. American shops list 90016-AA604 for theirs, the pins are new, and the front calipers use this car's bolt too. So the bolt's number proves nothing about the torque.
- **57 and 34 Nm are the regular Prius's** (2010–2015). Its rear calipers have the parking brake inside.
- **Autodoc's guides “for the Prius Plus” were made on other cars** (a RAV4, for one), so their torques count for nothing here.
- **Rear disc**: Jurid gives 11 mm as the least, Brembo and Toyota 10.5. That's one more reason for the steps to let the stamp on the disc decide.

Videos and forums are leads, not sources: the 2010–2015 Prius has other rear calipers, and its torques are wrong here.

## The screens

- **The task's page** (`Task.svelte`): what it is, when it's due and was last done, about how long, how hard, Start or Continue, all warnings with the dangers first, parts and tools to tick off for packing, all steps folded away, the owner's notes, and the sources. On its side, Start comes first.
- **One step at a time** (`Steps.svelte`): the 3D car on top (on the left when the phone lies on its side), the action in big letters, and a big Done that ticks and goes to the next open step. Every target is at least 64 px high. Arrows and swipes across the words go back and forth without ticking. On the picture, a finger turns the car. A ticked step's Done takes the tick back.
- **A list of all steps** is one tap away, to jump and to untick, with the notes below it.
- **After the last step**, a page says what's still open, or that it's all done. No praise.
- **The screen stays on** while a step is open, whatever the setting says, and nothing gets lost when the phone locks or the app closes: Continue goes to the step that was open.
- **Your notes**: the owner's text from the CRM (`how_to`). `logic/noteText.ts` reads the Markdown into plain pieces, and `NoteText.svelte` writes them as text. Never `{@html}`.
- **Links in the notes** open only if they're https and stand in the phone's copy of the CRM, letter by letter. `Links.kt` looks them up there itself, so the page can't make one up with something about the car in it.
- **A guide that a step leads to** opens over this one, and Back leads out again. It uses its own item's ticks.
- Parked only, like everything that asks for taps: setting off closes it, and the ticks stay.

## The picture

- `logic/guide.ts` makes one flat row of steps out of sections and rounds, each with its whole picture. For a turn of a round, it mirrors the view to that corner, side, or cylinder. So a chock at the opposite wheel is opposite for every wheel, which a test checks.
- `car/guide.ts` changes the painted car, and puts everything back afterward. Everything it points at is a node in the model ("The workshop" in [ui/model/CLAUDE.md](../../ui/model/CLAUDE.md)), and places come from there only. `car/guideParts.ts` has the names, and which node a part is in a turn. A test checks that every part of every step exists.
- `off` hides, `ghost` is glass, `raised` lifts an end by 25 cm and shows the stands. A jack point in the middle also lifts its end, with the floor jack under it, since that's what lifting looks like.
- **`highlight` is violet** (`--point`), which means nothing else in the app.
- **`move` takes the part along its `extras.out`**, and it rests off its place with a white arrow next to it. Two calm strokes, then it stands still, so a still picture draws nothing. A dipstick is out whenever a step is about it.
- **The three look-alike plugs have their names on every step that touches one**, the lit one in white.
- **`rear-axle-beam` is coral, with “Not here”**, wherever the rear gets lifted.
- **`extras.approximate`** puts a quiet “The place is approximate” under the picture. For the middle jack points, the step itself says to check the owner's manual first (`cautionsOf` in `logic/guide.ts`).
- `extras.marks` get their words, like LOW and FULL, when the part fills the picture.
- `seats-row2-folded` folds the second row. The third is folded anyway. With `load-floor`, the boot's lining is glass.
- **From below**, the floor isn't drawn, black plastic gets lighter, and a lamp goes with the camera, or there'd be nothing to see.
- The camera steps aside when an arrow would point right at it, and faces a bolt that turns. In the bay, the open hood is glass, since it hangs over the rear half.
- A name that isn't in the model leaves the car as it is, seen from the step's side.

## Ticks

- `logic/progress.ts` decides, and the phone keeps them (`GuideTicks.kt`), per CRM item, so the two wheel swaps don't share them: the guide's id, the item's `last.on` at the first tick, that day, the done steps, the packed things, and the open step. A step in a round is `round/turn/step`, like `cylinders/2/plug-in`.
- **They reset when the task was done in the CRM since**: `last.on` is newer than the kept one, and not before the day of the first tick. Correcting an old entry changes nothing. Without a CRM copy, they stay.
- "Start over" on the task's page clears them by hand, after a question.
- A step's `id` never changes, or its tick gets lost. The same goes for a part's or tool's `name`. Ticks for steps that are gone are ignored.

## Rules for the texts

- The repo is public: our own words, no sentences from manuals or videos. No plate, names, places, shops, prices, or dates.
- Plain and friendly, metric units, contractions, no "I".
- **Nothing asks anyone to open the hybrid battery, pull the service plug, or touch orange cables.** A job that would need that is a `shop` guide.
- **Steps undo what they did**: a clamp goes back on, stands come out before the car goes down, chocks go away, an adjuster gets set again. One lift, one line. The tests check the common ones.
- **A wheel swap uses the car's own jack at the sill.** A floor jack only goes to the two middle points, with stands under the sills.
- Dangers: exhaust gas (the car runs only outdoors), jack without stands, hot coolant, the engine starting in READY, orange cables, brake pressure that builds up by itself. The tests check some of them.
