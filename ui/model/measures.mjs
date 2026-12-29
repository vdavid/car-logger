/**
 * Every size of the load space, in meters, with where it's from and how far off it may be. `space.mjs` builds the
 * space and the seats from these alone. **David's tape measure goes into `tape.json`, in centimeters**: a number there
 * replaces the one here and is trusted to half a centimeter, for the model file (after a rebuild) and `fits.mjs` (at once).
 *
 * `kind`: `published` by Toyota, `measured` by others on a real one, `estimated` from photos and the 3D model.
 */
import { readFileSync } from 'node:fs';

const press = "Toyota's UK press kit for the Prius+, March 2020 (media.toyota.co.uk, 200312M)";
const japan = "Toyota's figures for the seven-seat Prius α, as listed on carblo.net and gazoo.com";
const kofferraum = 'kofferraum.org, Prius+ 2015';
const photo = "photos of the boot (carbuyer.co.uk, kofferraum.org)";
const source3d = "the 3D model's roof, scaled to the real height";

/** Half a centimeter: what a tape measure held by hand is good for. */
const tapeError = 0.005;

export const table = {
	floorHeight: { value: 0.7, error: 0.015, kind: 'published', source: `${press}; ADAC measured 0.71 to the sill, ${kofferraum} 0.72`, how: 'from the ground up to the boot floor, just inside the sill, car empty' },
	lengthSeven: { value: 0.375, error: 0.01, kind: 'published', source: `${press}; ${kofferraum}: 0.37`, how: "along the floor from the boot floor's rear edge to the upright third row" },
	lengthFive: { value: 0.985, error: 0.015, kind: 'published', source: `${press}; ${kofferraum}: 0.97`, how: "along the floor from the boot floor's rear edge to the second row's upright backs, seats slid all the way back" },
	lengthFolded: { value: 1.78, error: 0.02, kind: 'measured', source: kofferraum, how: "from the boot floor's rear edge to the front end of the folded second row" },
	lengthTwo: { value: 1.83, error: 0.03, kind: 'published', source: `${japan}; the front seats' place isn't said`, how: "from the boot floor's rear edge to the back of the front passenger seat, 5 cm above the folded seats, with the seat where it usually is" },
	archWidth: { value: 0.995, error: 0.01, kind: 'published', source: `${japan}; ${kofferraum}: 1.01`, how: 'between the side trims at the wheel arches, on the floor, at the narrowest place' },
	archHeight: { value: 0.2, error: 0.04, kind: 'estimated', source: photo, how: 'from the boot floor up to the flat top beside the third row, with the cup holder' },
	pocketWidth: { value: 1.58, error: 0.02, kind: 'published', source: press, how: 'behind the wheel arches, across the widest place' },
	openingWidth: { value: 1.105, error: 0.015, kind: 'published', source: `${press}; ${kofferraum}: 1.04`, how: "the tailgate opening's widest place, between the rubber seals" },
	sillWidth: { value: 1.0, error: 0.04, kind: 'estimated', source: photo, how: 'the tailgate opening, 10 cm above the sill' },
	topWidth: { value: 0.94, error: 0.05, kind: 'estimated', source: `${photo}, and the body in the 3D model`, how: 'the tailgate opening, 10 cm below its top edge' },
	openingHeight: { value: 0.73, error: 0.015, kind: 'published', source: `${press}; ${kofferraum}: 0.73`, how: "straight up from the sill to the level of the opening's top edge, in the middle" },
	heightRear: { value: 0.73, error: 0.02, kind: 'published', source: `${press}, with seven seats`, how: 'from the boot floor to the roof lining, 20 cm ahead of the sill' },
	heightFive: { value: 0.775, error: 0.02, kind: 'published', source: `${press}, with the third row folded`, how: 'from the folded third row to the roof lining, 60 cm ahead of the sill' },
	heightMiddle: { value: 0.81, error: 0.04, kind: 'estimated', source: source3d, how: 'from the folded second row to the roof lining, straight above its middle' },
	foldedRise: { value: 0.02, error: 0.02, kind: 'estimated', source: `${photo}; the press kit calls it fully flat, gazoo.com almost flat`, how: "how much higher the folded second row's front end is than the boot floor (a straight plank and a tape)" },
	cabinWidth: { value: 1.52, error: 0.03, kind: 'published', source: press, how: 'between the rear doors, at elbow height' },
	highWidth: { value: 1.2, error: 0.05, kind: 'estimated', source: "the body in the 3D model, scaled to the real width, less the trim", how: 'between the rear side windows, 60 cm above the folded seats' },
	tailgateLean: { value: 0.23, error: 0.04, kind: 'estimated', source: 'the 3D model', how: "tailgate closed: how much further ahead than the sill its inside is at the opening's top edge" },
	dashLength: { value: 2.72, error: 0.08, kind: 'estimated', source: 'the 3D model', how: "from the boot floor's rear edge to the dashboard, between the front seats, at the height of its top" },
	seatGap: { value: 0.22, error: 0.03, kind: 'estimated', source: 'the 3D model', how: 'between the backs of the front seats, at their widest' },
	consoleHeight: { value: 0.66, error: 0.05, kind: 'estimated', source: 'the 3D model', how: "from the ground to the top of the console's armrest" },
	trayVolume: { value: 0.06, error: 0.005, kind: 'published', source: `${press}: 60 liters, 345 mm deep, and part of the boot's liters. Smaller with a spare wheel`, how: "the box under the boot floor: is there one, or a spare wheel?" }
};

export const tapeFile = new URL('./tape.json', import.meta.url);

/** The table with the tape's numbers in it. `cm`: `{ name: centimeters | null }`. */
export function withTape(cm) {
	for (const [name, value] of Object.entries(cm)) {
		const known = table[name];
		if (!known) throw new Error(`tape.json: there's no measure called ${name}. Known: ${Object.keys(table).join(', ')}`);
		if (value === null) continue;
		// A meter value or a mistyped one would quietly build another car.
		if (typeof value !== 'number' || Math.abs(value / 100 - known.value) > Math.max(0.12, known.value * 0.15))
			throw new Error(`tape.json: ${name} is ${value}, but about ${(known.value * 100).toFixed(1)} is expected, in centimeters`);
	}
	return Object.fromEntries(
		Object.entries(table).map(([name, one]) =>
			[name, cm[name] == null ? one : { ...one, value: cm[name] / 100, error: tapeError, kind: 'measured', source: "David's tape measure (tape.json)" }]
		)
	);
}

export const measures = withTape(JSON.parse(readFileSync(tapeFile, 'utf8')));
