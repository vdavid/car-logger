import { describe, expect, it } from 'vitest';
import type { CarState, Signal } from '../bridge';
import {
	describe as words,
	inputsOf,
	nextEnergy,
	noEnergy,
	pictureOf,
	type Energy,
	type EnergyState,
	type Inputs
} from './energy';

type Values = [speed: number, rpm: number, amps: number];
/** One reading a second. */
const play = (all: Values[], from: Energy = noEnergy) => {
	let energy = from;
	return all.map(([speed, rpm, amps], i) => {
		energy = nextEnergy(energy, { speed, rpm, amps, at: i });
		return energy.state;
	});
};
const after = (values: Values) => nextEnergy(noEnergy, input(values, 0));
const input = ([speed, rpm, amps]: Values, at: number): Inputs => ({ speed, rpm, amps, at });

describe('energy states', () => {
	const cases: [EnergyState, Values][] = [
		['standing', [0, 0, 2.1]],
		['standing', [0, 0, 9]],
		['electric', [40, 0, 45]],
		['engine', [80, 1600, 0.5]],
		['engine-charging', [60, 1900, -30]],
		['both', [95, 3400, 90]],
		['braking', [50, 0, -70]],
		['coasting', [50, 0, 0]],
		['warming-up', [0, 1300, 0]],
		['standing-charging', [0, 1300, -18]]
	];
	it.each(cases)('is %s at speed, rpm, and amps %j', (state, values) => {
		expect(after(values).state).toBe(state);
	});

	it('shows no flow it does not know', () => {
		expect(nextEnergy(after([40, 0, 45]), undefined)).toBe(noEnergy);
		for (const state of ['unknown', 'standing', 'coasting'] as const)
			expect(pictureOf(state)).toEqual({ flows: {}, lit: {} });
	});
	it('lets fuel flow only with the engine on, and the battery only one way', () => {
		for (const [state, [, rpm, amps]] of cases) {
			const { flows } = pictureOf(state);
			expect('tank-engine' in flows).toBe(rpm > 0);
			if (flows['inverter-battery']) expect(flows['inverter-battery'].back ?? false).toBe(amps > 0);
		}
	});
});

describe('steadiness', () => {
	it('ignores a current that hovers around resting', () => {
		const hovering = [1, 3, -2, 3.2, 1.8, -3.1, 2].map((amps): Values => [80, 1600, amps]);
		expect(new Set(play(hovering))).toEqual(new Set(['engine']));
	});
	it('stays on battery until the current is really gone', () => {
		const fading = [40, 3, 2, 1.6].map((amps): Values => [40, 0, amps]);
		expect(new Set(play(fading))).toEqual(new Set(['electric']));
	});
	it('takes one odd reading for noise, and believes the second', () => {
		const drive: Values = [40, 0, 45];
		const engine: Values = [40, 1500, 45];
		expect(play([drive, engine, drive, drive])).toEqual(Array(4).fill('electric'));
		expect(play([drive, engine, engine])).toEqual(['electric', 'electric', 'both']);
	});
	it('counts readings, however often the state arrives', () => {
		let energy = after([40, 0, 45]);
		for (let i = 0; i < 10; i++) energy = nextEnergy(energy, input([40, 1500, 45], 1));
		expect(energy.state).toBe('electric');
		expect(nextEnergy(energy, input([40, 1500, 45], 2)).state).toBe('both');
	});
	it('starts over when the odd readings disagree with each other', () => {
		expect(
			play([
				[40, 0, 45],
				[40, 1500, 45],
				[40, 1500, 0],
				[40, 1500, 0]
			])
		).toEqual(['electric', 'electric', 'electric', 'engine']);
	});
	it('shows braking at once', () => {
		expect(
			play([
				[60, 0, 45],
				[55, 0, -60]
			])
		).toEqual(['electric', 'braking']);
	});
	it('goes unknown at once, and comes back at once', () => {
		const lost = nextEnergy(after([40, 0, 45]), undefined);
		expect(lost.state).toBe('unknown');
		expect(nextEnergy(lost, input([80, 1600, 0], 9)).state).toBe('engine');
	});
	it('is the same object while nothing changes, so nothing redraws', () => {
		const energy = after([40, 0, 45]);
		expect(nextEnergy(energy, input([41, 0, 47], 1))).toBe(energy);
	});
});

describe('inputs', () => {
	const now = 1_000_000;
	const signal = (num: number, age = 0): Signal => ({ num, ts: now - age, tier: 'fast' });
	const car = (signals: Record<string, Signal>, phase: 'live' | 'connecting' = 'live') =>
		({ now, link: { phase, since: 0 }, signals }) as unknown as CarState;
	const all = { speed_kmh: signal(40), rpm: signal(0), hv_current_a: signal(45, 800) };
	it('needs all three, from the last seconds', () => {
		expect(inputsOf(car(all), now)).toEqual({ speed: 40, rpm: 0, amps: 45, at: now - 800 });
		expect(inputsOf(car(all, 'connecting'), now + 4000), 'the link just dropped').toBeDefined();
		expect(inputsOf(car(all, 'connecting'), now + 4300)).toBeUndefined();
		expect(inputsOf(car({ ...all, rpm: signal(0, 9000) }), now)).toBeUndefined();
		for (const key of Object.keys(all))
			expect(
				inputsOf(car(Object.fromEntries(Object.entries(all).filter(([k]) => k !== key))), now)
			).toBeUndefined();
	});
});

describe('words', () => {
	it('says which way the power goes, always as a positive number', () => {
		expect(words(after([40, 0, 50]), 50, 200)).toMatchObject({ kw: 10, note: 'from battery' });
		expect(words(after([40, 0, -50]), -50, 200)).toMatchObject({ kw: 10, note: 'into battery' });
	});
	it('gives no kilowatts while resting, unknown, or turning around', () => {
		expect(words(after([80, 1600, 1]), 1, 200).kw).toBe(0);
		expect(words(noEnergy, undefined, 200).kw).toBeUndefined();
		expect(words(after([40, 0, -50]), 30, 200).kw).toBe(0);
	});
	it('says what it still knows without the battery’s power, and “unknown” only when that’s nothing', () => {
		const current = { kind: 'old', num: 12, age: 9000 } as const;
		const title = (speed?: number, rpm?: number) =>
			words(noEnergy, undefined, 200, { speed, rpm, current }).title;
		expect(title(50, 0)).toBe('Engine is off');
		expect(title(0, 0)).toBe('Standing still');
		expect(title(0)).toBe('Standing still');
		expect(title(0, 1300)).toBe('Engine is running');
		expect(title(50)).toBe('Power flow unknown');
		expect(title()).toBe('Power flow unknown');
		const left = words(noEnergy, undefined, 200, { speed: 50, rpm: 0, current });
		expect(left.kw).toBeUndefined();
		expect(left.note).toBe('Battery’s power last heard 9 s ago');
		expect(words(noEnergy, undefined, 200).note).toBe('Waiting for the battery’s power');
	});
	it('explains what the battery feeds in a standing car', () => {
		expect(words(after([0, 0, 2]), 2, 200)).toMatchObject({
			kw: 0.4,
			note: 'for the car’s electronics'
		});
	});
});
