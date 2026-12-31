import { describe, expect, it } from 'vitest';
import type { CarHealth } from '../bridge';
import { simHealth } from '../sim/health';
import {
	findings,
	missing,
	otherResults,
	readHealth,
	summary,
	type Finding,
	type FindingId,
	type Now
} from './health';
import type { History } from './history';
import type { Reading } from './reading';

/** Everything in here is made up. */
const day = 86_400_000;
const nothing: Reading = { kind: 'missing' };
const silent: Now = {
	codes: nothing,
	pending: nothing,
	lamp: nothing,
	volts: nothing,
	now: 100 * day
};
const text = (value: string): Reading => ({ kind: 'live', text: value, age: 0 });

const all = (sent: CarHealth, now: Partial<Now> = {}, history: History | null = null) =>
	findings(readHealth(sent), history, { ...silent, ...now });
const find = (id: FindingId, ...args: Parameters<typeof all>): Finding | undefined =>
	all(...args).find((it) => it.id === id);
/** One a day, each with these facts. */
const drives = (...facts: object[]) => ({
	drives: facts.map((it, i) => ({ id: `d${i}`, from: i * day, to: i * day + 1000, ...it }))
});
const flow = (value: number, more = {}) => ({
	tests: [
		{
			ts: value * 1000,
			monitor: '31',
			test: 'BD',
			unit: 'kPa',
			value,
			min: 1,
			passed: value >= 1,
			...more
		}
	]
});

describe('EGR flow', () => {
	const state = (...values: number[]) =>
		find('egr', drives(...values.map((it) => flow(it))))?.state;
	it.each([
		[[21], 'fine'],
		[[16, 15.5, 15], 'fine'],
		// One low value isn't a fault.
		[[20, 20, 9], 'fine'],
		[[9], 'watch'],
		[[13, 12, 12.5], 'watch'],
		[[7, 6, 7.5], 'bad'],
		// The car's own test failed: once can be odd, twice isn't.
		[[16, 0.6], 'watch'],
		[[16, 0.6, 0.5], 'bad']
	])('%j is %s', (values, want) => expect(state(...values)).toBe(want));

	it('says how much it knows, and where the range is from', () => {
		const it = find('egr', drives(flow(16), flow(17)))!;
		expect(it.value).toBe('17.0 kPa');
		expect(it.basis).toBe('Based on 2 results');
		expect(it.range?.source).toBe('Owners on PriusChat');
		expect(it.trend?.points.map(({ value }) => value)).toEqual([16, 17]);
	});
	it('leaves out a test that hasn’t run', () => {
		expect(find('egr', drives(flow(0, { min: undefined, passed: undefined })))).toBeUndefined();
	});
	it('takes the phone’s own results, and none twice', () => {
		const own = { tests: [...flow(16).tests, ...flow(18).tests] };
		expect(find('egr', { ...drives(flow(16)), ...own })?.basis).toBe('Based on 2 results');
		expect(find('egr', { tests: own.tests })?.value).toBe('18.0 kPa');
	});
});

describe('engine temperature', () => {
	const drive = (steady: number, movingS = 1500) => ({
		movingS,
		coolant: { first: 10, max: steady + 2, steady, laterS: 900, laterColdS: steady < 80 ? 600 : 0 }
	});
	const state = (...all: object[]) => find('coolant', drives(...all))?.state;
	it('blames the thermostat only after three long drives', () => {
		expect(state(drive(70), drive(71))).toBe('open');
		expect(state(drive(70), drive(71), drive(69))).toBe('bad');
		expect(state(drive(87), drive(86), drive(88))).toBe('fine');
	});
	it('doesn’t expect a short drive to warm the engine', () => {
		const short = drive(66, 400);
		expect(state(short, short, short, short)).toBe('open');
		expect(find('coolant', drives(short, short))?.basis).toMatch(
			/^None of 2 drives was long enough/
		);
	});
	it('says when it’s too hot, whatever else', () => expect(state(drive(112))).toBe('bad'));
	it('says how much of the time it was too cool', () => {
		const rows = find('coolant', drives(drive(70)))?.rows;
		expect(rows).toEqual([{ label: 'Below 80 °C, after ten minutes', value: '67% of the time' }]);
	});
});

describe('fuel mixture', () => {
	const trim = (long: number, short = 0) => ({ trim: { n: 5, short, long } });
	const state = (...all: object[]) => find('mixture', drives(...all))?.state;
	it('adds up both corrections, and waits for three drives', () => {
		expect(state(trim(30), trim(30))).toBe('open');
		expect(state(trim(7, 5), trim(7, 5), trim(7, 5))).toBe('watch');
		expect(state(trim(7, -5), trim(7, -5), trim(7, -5))).toBe('fine');
		expect(state(trim(-25), trim(-25), trim(-25))).toBe('bad');
	});
	it('isn’t shaken by one odd drive', () =>
		expect(state(trim(1), trim(2), trim(28), trim(1), trim(0))).toBe('fine'));
	it('knows lean from rich', () => {
		expect(find('mixture', drives(trim(15), trim(15), trim(15)))?.next).toMatch(
			/leak in the intake/
		);
		expect(find('mixture', drives(trim(-15), trim(-15), trim(-15)))?.next).toMatch(/injector/);
	});
});

describe('the rest', () => {
	const result = (monitor: string, test: string, value: number, passed = true) => ({
		ts: 5,
		monitor,
		test,
		value,
		passed
	});
	it('names the cylinder that misfires', () => {
		const tests = [
			result('A2', '0B', 0),
			result('A3', '0B', 14),
			result('A3', '0C', 30),
			result('A4', '0C', 0)
		];
		const it = find('misfires', { tests })!;
		expect([it.state, it.value]).toEqual(['watch', '30, most in cylinder 2']);
		expect(it.next).toMatch(/cylinder 2/);
		expect(find('misfires', drives({ misfires: [0, 0, 0, 0] }))).toMatchObject({
			state: 'fine',
			value: 'None'
		});
	});
	it('doesn’t worry about a catalyst right above its limit', () => {
		const near = { ...result('21', 'A9', 0.231), min: 0.23 };
		expect(find('catalyst', { tests: [near] })?.state).toBe('fine');
		const failed = [1, 2].map((ts) => ({ ...near, ts, value: 0.2, passed: false }));
		expect(find('catalyst', { tests: [failed[0]] })?.state).toBe('watch');
		expect(find('catalyst', { tests: failed })?.state).toBe('bad');
	});
	it('compares the blocks with their own past only', () => {
		const block = (avg: number) => ({ blocks: { max: avg + 50, rest: { n: 5, avg } } });
		const row = (avg: number, count: number) => Array.from({ length: count }, () => block(avg));
		expect(find('blocks', drives(...row(400, 5)))?.state).toBe('open');
		expect(find('blocks', drives(...row(100, 20)))?.state).toBe('fine');
		expect(find('blocks', drives(...row(100, 15), ...row(220, 5)))?.state).toBe('watch');
	});
	it('says when the car probably doesn’t measure the resistance', () => {
		const same = { blocks: { max: 100 }, milliohm: Array(8).fill(12) };
		expect(find('blocks', drives(same))?.rows?.at(-1)?.value).toMatch(/not measured/);
	});
	it('needs a rest to judge the 12 V battery', () => {
		const charging = { v12: { n: 9, min: 14, max: 14.6, avg: 14.4 } };
		expect(find('twelve', drives(charging))).toMatchObject({
			state: 'open',
			value: '14.4 V charging'
		});
		const history = (volts: number): History => ({
			drives: [],
			adapter: [
				...[1, 2, 3].map((at) => ({ at, mv: 14_400, sinceCar: 0, carMv: 14_400 })),
				...[4, 5, 6].map((at) => ({ at, mv: volts * 1000, sinceCar: 9 * 3_600_000 }))
			]
		});
		expect(find('twelve', drives(charging), {}, history(12.7))?.state).toBe('fine');
		expect(find('twelve', drives(charging), {}, history(11.9))?.state).toBe('bad');
	});
	it('notices a pump that stands still', () => {
		const pump = (still: number) => drives({ heat: { inverter: 30, pump: [4, still] } });
		expect(find('inverter', pump(0))?.state).toBe('fine');
		expect(find('inverter', pump(4))?.state).toBe('bad');
	});
	it('gives the car time for its checks after the codes were cleared', () => {
		const ready = (km: number, warmUps: number) =>
			drives({ ready: { ts: 1, done: ['egr'], open: ['catalyst'] }, cleared: [1, km], warmUps });
		expect(find('checks', ready(40, 3))?.state).toBe('open');
		expect(find('checks', ready(2000, 90))).toMatchObject({
			state: 'watch',
			value: '1 of 2 not done'
		});
	});
	it('tells sure codes from pending ones', () => {
		expect(find('codes', {}, { codes: text('') })?.state).toBe('fine');
		expect(find('codes', {}, { codes: text('P0401'), pending: text('P0401') })?.state).toBe(
			'watch'
		);
		expect(find('codes', {}, { codes: text('P0401,P0420'), pending: text('P0420') })?.state).toBe(
			'bad'
		);
		expect(find('codes', {}, { codes: text(''), lamp: text('on') })?.state).toBe('bad');
	});
	it('shows results that nobody here knows, with their limits', () => {
		const health = readHealth({
			tests: [{ ...result('55', 'E1', 16), min: 1, max: 255 }, result('A2', '0B', 0)]
		});
		expect(otherResults(health)).toEqual([
			{ label: 'Self-test 55 E1', value: '16, limit: 1 to 255' }
		]);
	});
});

describe('the page', () => {
	const of = (name: string) => all(simHealth(`health-${name}`, 100 * day), { codes: text('') });
	it('has the worst first', () => {
		const states = of('mixed').map(({ state }) => state);
		const order = ['bad', 'watch', 'open', 'fine'];
		expect(states).toEqual(states.toSorted((a, b) => order.indexOf(a) - order.indexOf(b)));
		expect(states[0]).toBe('bad');
		expect(summary(of('mixed'))).toEqual({ text: '1 to look into', state: 'bad' });
	});
	it('stays calm about a healthy car, and one that it hardly knows', () => {
		for (const name of ['fine', 'early', 'none'])
			expect(summary(of(name)).state, name).toBe('fine');
	});
	it('says what it doesn’t know, and why', () => {
		expect(missing([]).length).toBe(16);
		expect(missing(of('fine')).map(([name]) => name)).toEqual([
			'Valve timing',
			'Oil pressure and temperature'
		]);
	});
	it('never says I, and ends its sentences', () => {
		for (const it of ['mixed', 'fine', 'early'].flatMap(of)) {
			for (const words of [it.means, it.next]) expect(words, it.id).toMatch(/\.$/);
			expect(`${it.means} ${it.next}`).not.toMatch(/\bI\b|\bI’/);
		}
	});
	it('takes an odd answer without breaking', () => {
		const odd = {
			drives: [
				null,
				7,
				{},
				{
					id: 'a',
					from: 1,
					to: 2,
					coolant: 5,
					trim: { n: 'x' },
					tests: [1, { ts: 2 }],
					heat: [],
					pump: [1]
				}
			],
			tests: 'x'
		};
		expect(readHealth(odd).drives.length).toBe(1);
		expect(all(odd)).toEqual([]);
		expect(readHealth({}).results).toEqual([]);
	});
});
