import { describe, expect, it } from 'vitest';
import type { Energy, EnergyState } from './energy';
import { freshness, isStill, momentOf, moves, peak, remember, runs, type Moment } from './trace';

const second = 1000;
const at = (seconds: number, share = 0, engine = false): Moment => ({
	at: seconds * second,
	share,
	engine
});
const energy = (state: EnergyState, battery: Energy['battery'], engine = false): Energy => ({
	state,
	battery,
	engine,
	moving: true
});
const power = (kw: number, battery: Energy['battery']) => ({
	title: '',
	tone: 'quiet' as const,
	note: '',
	kw,
	battery
});

describe('a moment', () => {
	it('points to the right out of the battery, and to the left into it', () => {
		const out = momentOf(energy('electric', 'out'), power(7.5, 'out'), 5)!;
		const into = momentOf(energy('braking', 'in'), power(7.5, 'in'), 5)!;
		expect(out.share).toBeCloseTo(0.5);
		expect(into.share).toBeCloseTo(-0.5);
	});
	it('is nothing while the battery rests, and missing while nobody knows', () => {
		expect(momentOf(energy('engine', 'rest', true), power(0, 'rest'), 5)).toEqual(
			at(0.005, 0, true)
		);
		expect(momentOf(energy('unknown', 'rest'), power(3, 'rest'), 5)).toBeUndefined();
		expect(momentOf(energy('electric', 'out'), power(3, 'out'), undefined)).toBeUndefined();
	});
});

describe('the last half minute', () => {
	it('takes each reading once, and is the same list while nothing changes', () => {
		const one = remember([], at(1, 0.5), 1200);
		expect(one).toEqual([at(1, 0.5)]);
		expect(remember(one, at(1, 0.6), 1400)).toBe(one);
		expect(remember(one, undefined, 1400)).toBe(one);
	});
	it('forgets what is older, but for the one that the edge needs', () => {
		let trace: Moment[] = [];
		for (let s = 0; s <= 60; s++) trace = remember(trace, at(s, s / 100), s * second);
		expect(trace[0].at).toBe(30 * second);
		expect(remember(trace, undefined, 200 * second)).toEqual([]);
	});
	it('starts over when the clock was set back', () => {
		expect(remember([at(100, 0.5)], at(10, 0.2), 10 * second)).toEqual([at(10, 0.2)]);
	});
	it('draws no line across silence', () => {
		const trace = [at(1, 0.1), at(2, 0.2), at(12, 0.3), at(13, 0.3)];
		expect(runs(trace).map((run) => run.length)).toEqual([2, 2]);
	});
});

describe('the peak', () => {
	it('stays a moment, then sinks', () => {
		const trace = [at(0, 0.8), at(1, 0.2)];
		expect(peak(trace, 'out', 2 * second)).toBeCloseTo(0.8);
		const later = peak(trace, 'out', 12 * second);
		expect(later).toBeLessThan(0.7);
		expect(later).toBeGreaterThan(0.4);
	});
	it('is each side’s own', () => {
		const trace = [at(0, 0.8), at(1, -0.3)];
		expect(peak(trace, 'in', 1 * second)).toBeCloseTo(0.3);
		expect(peak([at(0, 0.8)], 'in', 0)).toBe(0);
	});
});

describe('motion', () => {
	it('flows on the road and while charging, and rests at a red light', () => {
		expect(moves(energy('electric', 'out'))).toBe(true);
		expect(moves(energy('standing-charging', 'in', true))).toBe(true);
		expect(moves(energy('standing', 'out'))).toBe(false);
		expect(moves(energy('coasting', 'rest'))).toBe(false);
	});
	it('fades a value that gets old before it counts as unknown', () => {
		expect(freshness(1 * second)).toBe(1);
		expect(freshness(3.75 * second)).toBeCloseTo(0.5);
		expect(freshness(5 * second)).toBe(0);
	});
	it('is still with nothing to see, or once the same thing fills the whole height', () => {
		expect(isStill([], 0)).toBe(true);
		expect(isStill([at(1), at(2)], 2 * second)).toBe(true);
		expect(isStill([at(1, 0, true), at(2, 0, true)], 2 * second)).toBe(false);
		const running = Array.from({ length: 40 }, (_, s) => at(s, 0, true));
		expect(isStill(running, 39 * second)).toBe(true);
		expect(isStill([at(1, 0.4), at(2)], 2 * second)).toBe(false);
	});
});
