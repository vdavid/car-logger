/**
 * Who drives and who charges, from speed, engine speed, and battery current. The words and the 3D view both follow this
 * one decision, so they can't disagree.
 */
import type { CarState } from '../bridge';
import { ago, number } from './format';
import { read, recentNum, type Reading } from './reading';

export type EnergyState =
	| 'unknown'
	| 'standing'
	| 'electric'
	| 'engine'
	| 'engine-charging'
	| 'both'
	| 'braking'
	| 'coasting'
	| 'warming-up'
	| 'standing-charging';

export type Battery = 'rest' | 'out' | 'in';

/** Values of the last seconds only: a wrong arrow is worse than none. */
export interface Inputs {
	speed: number;
	rpm: number;
	/** Positive leaves the battery. */
	amps: number;
	/** When the current was measured. Two calls with the same one are the same reading. */
	at: number;
}

export interface Energy {
	state: EnergyState;
	moving: boolean;
	engine: boolean;
	battery: Battery;
	/** A state seen once. It has to be there in the next reading too. */
	waiting?: { state: EnergyState; at: number };
}

export const noEnergy: Energy = { state: 'unknown', moving: false, engine: false, battery: 'rest' };

/** Each switch has two edges, so a value hovering near one doesn't flip it. */
const edges = {
	moving: { on: 2, off: 1 },
	engine: { on: 400, off: 100 },
	battery: { on: 3.5, off: 1.5 }
};
const past = (was: boolean, value: number, { on, off }: { on: number; off: number }) =>
	was ? value >= off : value >= on;

export function inputsOf(car: CarState | null, now: number): Inputs | undefined {
	const current = read(car, 'hv_current_a', now);
	const amps = recentNum(current);
	const speed = recentNum(read(car, 'speed_kmh', now));
	const rpm = recentNum(read(car, 'rpm', now));
	if (amps === undefined || speed === undefined || rpm === undefined) return undefined;
	return { speed, rpm, amps, at: car!.signals.hv_current_a.ts };
}

function stateOf(moving: boolean, engine: boolean, battery: Battery): EnergyState {
	if (!moving) {
		if (!engine) return 'standing';
		return battery === 'in' ? 'standing-charging' : 'warming-up';
	}
	if (engine) return battery === 'in' ? 'engine-charging' : battery === 'out' ? 'both' : 'engine';
	return battery === 'in' ? 'braking' : battery === 'out' ? 'electric' : 'coasting';
}

/**
 * The next state. The three values are up to a second apart, so mixtures that never happened turn up: a new state counts
 * from its second reading on. Braking shows at once, since that's when David looks.
 */
export function nextEnergy(previous: Energy, input: Inputs | undefined): Energy {
	if (!input) return previous.state === 'unknown' ? previous : noEnergy;
	const fresh = previous.state === 'unknown';
	const moving = past(previous.moving, input.speed, edges.moving);
	const engine = past(previous.engine, input.rpm, edges.engine);
	const side: Battery = input.amps > 0 ? 'out' : 'in';
	const flowing = past(previous.battery === side, Math.abs(input.amps), edges.battery);
	const battery = flowing ? side : 'rest';
	const state = stateOf(moving, engine, battery);
	const next: Energy = { state, moving, engine, battery };

	if (fresh || state === previous.state || state === 'braking') return same(previous, next);
	const seenBefore = previous.waiting?.state === state && input.at > previous.waiting.at;
	if (seenBefore) return next;
	if (previous.waiting?.state === state) return previous;
	return { ...previous, waiting: { state, at: input.at } };
}

/** The same object when nothing changed, so nothing redraws. */
function same(previous: Energy, next: Energy): Energy {
	const equal =
		!previous.waiting &&
		previous.state === next.state &&
		previous.moving === next.moving &&
		previous.engine === next.engine &&
		previous.battery === next.battery;
	return equal ? previous : next;
}

export type Tone = 'fuel' | 'out' | 'in' | 'quiet';

const words: Record<EnergyState, { title: string; tone: Tone }> = {
	unknown: { title: 'Power flow unknown', tone: 'quiet' },
	standing: { title: 'Standing still', tone: 'quiet' },
	electric: { title: 'Driving on battery', tone: 'out' },
	engine: { title: 'Engine drives', tone: 'fuel' },
	'engine-charging': { title: 'Engine drives and charges', tone: 'fuel' },
	both: { title: 'Engine and battery drive', tone: 'out' },
	braking: { title: 'Braking charges battery', tone: 'in' },
	coasting: { title: 'Coasting', tone: 'quiet' },
	'warming-up': { title: 'Engine is warming up', tone: 'fuel' },
	'standing-charging': { title: 'Engine charges battery', tone: 'in' }
};

export interface EnergyWords {
	title: string;
	tone: Tone;
	/** What the battery does, always positive, with its direction. Missing when nothing is known. */
	kw?: number;
	battery: Battery;
	/** After the kilowatts, or alone. */
	note: string;
}

/** What's left to say when one of the three is missing. */
export interface Rest {
	speed?: number;
	rpm?: number;
	/** However old. */
	current: Reading;
}

/** Without the current, speed and rpm still say something. Nothing is known only once those are old too. */
function withoutPower({ speed, rpm, current }: Rest): EnergyWords {
	const note =
		current.kind === 'missing'
			? 'Waiting for the battery’s power'
			: `Battery’s power last heard ${ago(current.age)}`;
	const quiet = { tone: 'quiet', battery: 'rest', note } as const;
	if (rpm !== undefined && rpm >= edges.engine.on)
		return { ...quiet, title: 'Engine is running', tone: 'fuel' };
	if (speed !== undefined && speed < edges.moving.on) return { ...quiet, title: 'Standing still' };
	if (rpm !== undefined) return { ...quiet, title: 'Engine is off' };
	return { ...quiet, title: words.unknown.title };
}

export function describe(
	energy: Energy,
	amps: number | undefined,
	volts: number,
	rest: Rest = { current: { kind: 'missing' } }
): EnergyWords {
	const { title, tone } = words[energy.state];
	if (energy.state === 'unknown' || amps === undefined) return withoutPower(rest);
	const { battery } = energy;
	// For the one reading a new state waits, the current may already flow the other way.
	const turned = (battery === 'in' && amps > 0) || (battery === 'out' && amps < 0);
	const kw = turned ? 0 : (Math.abs(amps) * volts) / 1000;
	if (energy.state === 'standing' && battery !== 'in')
		return { title, tone, kw, battery, note: 'for the car’s electronics' };
	if (battery === 'rest') return { title, tone, kw: 0, battery, note: 'Battery is resting' };
	return { title, tone, kw, battery, note: battery === 'in' ? 'into battery' : 'from battery' };
}

export const kilowatts = (kw: number) => `${number(kw, kw < 9.95 ? 1 : 0)} kW`;

/** The 3D view's parts, and the paths energy takes between them. */
export type Part = 'tank' | 'engine' | 'generator' | 'motor' | 'inverter' | 'battery' | 'wheels';
export type Path =
	| 'tank-engine'
	| 'engine-gears'
	| 'engine-generator'
	| 'generator-inverter'
	| 'inverter-battery'
	| 'inverter-motor'
	| 'gears-wheels';
export type Paint = 'fuel' | 'out' | 'in' | 'both';
export interface Flow {
	paint: Paint;
	/** Against the direction in the path's name. */
	back?: boolean;
}
export interface Picture {
	flows: Partial<Record<Path, Flow>>;
	lit: Partial<Record<Part, Paint>>;
}

const fuel: Flow = { paint: 'fuel' };
const out: Flow = { paint: 'out' };
const into: Flow = { paint: 'in' };
const nothing: Picture = { flows: {}, lit: {} };

const pictures: Record<EnergyState, Picture> = {
	unknown: nothing,
	standing: nothing,
	coasting: nothing,
	electric: {
		flows: {
			'inverter-battery': { ...out, back: true },
			'inverter-motor': out,
			'gears-wheels': out
		},
		lit: { battery: 'out', inverter: 'out', motor: 'out', wheels: 'out' }
	},
	engine: {
		flows: { 'tank-engine': fuel, 'engine-gears': fuel, 'gears-wheels': fuel },
		lit: { tank: 'fuel', engine: 'fuel', wheels: 'fuel' }
	},
	'engine-charging': {
		flows: {
			'tank-engine': fuel,
			'engine-gears': fuel,
			'gears-wheels': fuel,
			'generator-inverter': into,
			'inverter-battery': into
		},
		lit: {
			tank: 'fuel',
			engine: 'fuel',
			wheels: 'fuel',
			generator: 'in',
			inverter: 'in',
			battery: 'in'
		}
	},
	both: {
		flows: {
			'tank-engine': fuel,
			'engine-gears': fuel,
			'inverter-battery': { ...out, back: true },
			'inverter-motor': out,
			'gears-wheels': { paint: 'both' }
		},
		lit: {
			tank: 'fuel',
			engine: 'fuel',
			battery: 'out',
			inverter: 'out',
			motor: 'out',
			wheels: 'both'
		}
	},
	braking: {
		flows: {
			'gears-wheels': { ...into, back: true },
			'inverter-motor': { ...into, back: true },
			'inverter-battery': into
		},
		lit: { wheels: 'in', motor: 'in', inverter: 'in', battery: 'in' }
	},
	'warming-up': { flows: { 'tank-engine': fuel }, lit: { tank: 'fuel', engine: 'fuel' } },
	'standing-charging': {
		flows: {
			'tank-engine': fuel,
			'engine-generator': fuel,
			'generator-inverter': into,
			'inverter-battery': into
		},
		lit: { tank: 'fuel', engine: 'fuel', generator: 'in', inverter: 'in', battery: 'in' }
	}
};

export const pictureOf = (state: EnergyState) => pictures[state];
