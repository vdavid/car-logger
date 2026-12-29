/**
 * What the guides' pictures know about each part besides what the 3D model says: what to call it, and which node it is in a
 * turn of a round. Places, and the way a part comes off, are in the model ([model docs](../../model/CLAUDE.md), "The workshop").
 */
import type { PartName } from '../guides/parts';
import type { Turn } from '../logic/guide';

interface About {
	/** On the picture. Empty for what needs no name. */
	name: string;
	/** Its bolts are turned from the middle of the car, so from the wheel's side they seem to go the wrong way. */
	boltsInside?: boolean;
	/** More of it, in other nodes. */
	also?: RegExp;
	/** Where it is, from its node's origin. For one with a long hose, which would move its middle. */
	middle?: readonly [number, number, number];
	/** Meters around its middle that have to be in the picture, so one sees where it is. */
	room?: number;
	/** Out of its place while a step is about it, since that's how one reads it. */
	pulled?: boolean;
	/** What else is in the way. */
	behind?: string[];
	/** Where to look at it from, in degrees around and up, when its side's usual place is no good. */
	from?: readonly [number, number];
}

export const about: Record<PartName, About> = {
	'jack-point-front': { name: 'Front jack point' },
	'jack-point-rear': { name: 'Rear jack point' },
	'jack-point-fl': { name: 'Support point' },
	'jack-point-fr': { name: 'Support point' },
	'jack-point-rl': { name: 'Support point' },
	'jack-point-rr': { name: 'Support point' },
	'under-cover': { name: 'Cover' },
	'under-cover-flap': { name: 'Flap', from: [24, -40] },
	'drain-plug': { name: 'Oil drain plug', from: [24, -62], room: 0.26 },
	'oil-filter': { name: 'Oil filter', from: [24, -62], room: 0.26 },
	// From below and the car's right, all three show.
	'transaxle-fill-plug': { name: 'Transaxle, fill', from: [-52, -33] },
	'transaxle-drain-plug': { name: 'Transaxle, drain', from: [-52, -33] },
	'inverter-coolant-drain-plug': { name: 'Inverter coolant', from: [-52, -33] },
	'radiator-drain-cock': { name: 'Drain tap' },
	exhaust: { name: 'Exhaust' },

	'oil-dipstick': { name: 'Dipstick', pulled: true },
	'oil-filler-cap': { name: 'Oil cap' },
	'engine-coolant-tank': { name: 'Engine’s coolant' },
	'inverter-coolant-tank': { name: 'Inverter’s coolant' },
	'brake-fluid-tank': { name: 'Brake fluid' },
	'air-filter-box': { name: 'Air filter’s box' },
	'air-filter': { name: 'Air filter' },
	engine: { name: 'Engine' },
	'engine-cover': { name: 'Engine’s cover' },
	'ignition-coil': { name: 'Ignition coil' },
	'spark-plug': { name: 'Spark plug' },
	inverter: { name: 'Inverter' },
	'orange-cables': { name: 'Orange cables' },
	transaxle: { name: 'Transaxle' },
	radiator: { name: 'Radiator' },
	'radiator-hoses': { name: 'Hoses' },

	'wiper-left': { name: 'Wiper' },
	'wiper-right': { name: 'Wiper' },
	'cowl-cover': { name: 'Cover' },
	'cowl-brace': { name: 'Bracket' },
	'cowl-tray': { name: 'Tray' },
	'wiper-motor': { name: 'Wiper motor' },

	'wheel-fl': { name: 'Front left wheel' },
	'wheel-fr': { name: 'Front right wheel' },
	'wheel-rl': { name: 'Rear left wheel' },
	'wheel-rr': { name: 'Rear right wheel' },
	'wheel-nuts': { name: 'Nuts' },
	'wheel-hub': { name: 'Hub' },
	'tire-valve': { name: 'Valve', room: 0.36 },
	'brake-disc-front': { name: 'Brake disc' },
	'brake-disc-rear': { name: 'Brake disc' },
	'brake-caliper-front': { name: 'Caliper', boltsInside: true, middle: [0, 0.02, -0.14] },
	'brake-caliper-rear': { name: 'Caliper', boltsInside: true, middle: [0, 0.02, -0.14] },
	'brake-bracket-rear': { name: 'Bracket', boltsInside: true },
	'brake-pads-front': { name: 'Pads' },
	'brake-pads-rear': { name: 'Pads' },
	'brake-slide-pins-rear': { name: 'Slide pins' },

	'glove-box': { name: 'Glove box' },
	'cabin-filter-cover': { name: 'Filter’s lid' },
	'cabin-air-filter': { name: 'Cabin filter' },
	'battery-vent': { name: 'Vent' },
	'hybrid-battery': { name: 'Hybrid battery' },
	dashboard: { name: 'Dashboard' },
	'air-vents': { name: 'Air vents' },
	'brake-pedal': { name: 'Brake pedal', from: [122, 20], behind: ['door-fl'], room: 0.25 },
	'parking-brake-pedal': {
		name: 'Parking brake',
		from: [122, 20],
		behind: ['door-fl'],
		room: 0.25
	},

	'battery-12v': { name: '12 V battery' },
	'battery-12v-minus': { name: 'Minus pole' },
	'boot-side-box-right': { name: 'Side box' },

	'lamps-front': { name: 'Front lamps' },
	'lamps-rear': { name: 'Rear lamps', also: /^lamp-stop$/ },
	'lamps-plate': { name: 'Plate’s lamps' },
	hood: { name: 'Hood' },
	body: { name: '', also: /^body-/ },
	windshield: { name: 'Windshield' }
};

/** They look the same, and the wrong one costs a transaxle or an inverter. So where one is touched, all have their names. */
export const alike: PartName[] = [
	'transaxle-fill-plug',
	'transaxle-drain-plug',
	'inverter-coolant-drain-plug'
];

/** The model has each part once per place: the plain name is the front left wheel, the left brake, or the first cylinder. */
export function nodeOf(name: PartName, { x, z, cylinder }: Turn): string {
	if (/^(wheel-nuts|wheel-hub|tire-valve)$/.test(name))
		return x || z ? `${name}-${z ? 'r' : 'f'}${x ? 'r' : 'l'}` : name;
	if (/^brake-.+-(front|rear)$/.test(name)) return x ? `${name}-right` : name;
	if (/^(ignition-coil|spark-plug)$/.test(name) && cylinder && cylinder > 1)
		return `${name}-${cylinder}`;
	return name;
}
