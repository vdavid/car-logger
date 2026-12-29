/**
 * Which source piece becomes which part, and how far simplifying may move a surface.
 *
 * `rules` are tried in order against "<material> / <group>"; the first match wins, and anything unmatched fails the
 * build, so a changed source can't lose a piece silently. `part: null` leaves a piece out on purpose. A part may be
 * split by place:
 * - `wheels`: into <part>-fl, -fr, -rl, -rr
 * - `glass`: into glass-front (windscreen, front doors) and glass-rear (the tinted ones), cut at the B-pillar
 * - `ends`: into <part>-front and <part>-rear
 */
export const rules = [
	// The author's sample plates.
	{ match: /LicPlate/, part: null },
	// Hidden behind the bumper once it's translucent: a flat card that would show as a black box.
	{ match: /\/ Radiator$/, part: null },

	{ match: /\/ (Tire|nipel)\d?$/, part: 'tire', split: 'wheels' },
	{ match: /\/ Rim(Bolts)?\d?$/, part: 'rim', split: 'wheels' },
	{ match: /\/ Brake(Disk|s)\d?$/, part: 'brake', split: 'wheels' },

	{ match: /^carpaint|\/ Roof$/, part: 'body' },
	{ match: /\/ BodyGlass$/, part: 'glass', split: 'glass' },
	{ match: /\/ Salon$/, part: 'interior' },

	{ match: /^redglass/, part: 'lights-rear' },
	// The daytime lights; the other lamps are chrome behind clear glass.
	{ match: /\/ FrontGabaritRefl$/, part: 'lights-front' },
	{ match: /^(clear|orange)glass/, part: 'lens' },

	// The hybrids' blue behind the Toyota badges.
	{ match: /^blue/, part: 'badge' },
	{ match: /^(chrome|mirror)/, part: 'chrome' },
	{ match: /^black/, part: 'trim' },

];

/** The most a surface may move, in millimeters: what shows as a silhouette or a reflection stays tightest. */
export const maxErrorMm = {
	body: 0.15,
	glass: 0.5,
	lens: 0.8,
	lights: 1,
	chrome: 0.8,
	bezel: 1,
	badge: 0.5,
	trim: 1,
	rim: 0.8,
	brake: 1.5,
	tire: 1.2,
	interior: 3
};

/** For the rims of rims.mjs: drawn once for all four wheels, so they can afford it. */
export const ownRimErrorMm = 0.06;

/** The 2012 Prius Plus's length sets the scale; the facelift adds its longer nose. */
export const carLengthM = 4.615;
/** The B-pillar's middle, from the car's center. */
export const bPillarZ = 0.0;

/** The page loads this on a phone too. */
export const budgetBytes = 2.6 * 1024 * 1024;

/** From the download's license.txt; travels inside the built file, and the page shows it from there. */
export const credit = {
	title: '2012 Toyota Prius V',
	author: 'Nieve5677 / iori308408 (https://sketchfab.com/iori308408)',
	source: 'https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22',
	license: 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)',
	changes: 'simplified, recolored, and reshaped into the 2015 facelift'
};
