import { expect, it } from 'vitest';
import { nearestAt, pathOf, timeTicks, valueTicks } from './chart';
import { crmCar } from './crm';
import type { AdapterReading } from './history';
import { adapterOff, fullness, ownChecks, restingOf, voltsIn } from './twelveVolts';

const hour = 3_600_000;
const pair = (at: number, mv: number, carMv: number): AdapterReading => ({
	at,
	mv,
	sinceCar: 0,
	carMv
});
const pairs = [pair(1, 14_800, 14_600), pair(2, 14_700, 14_600), pair(3, 14_800, 14_550)];

it('knows how far off the adapter is only after three comparisons', () => {
	expect(adapterOff(pairs.slice(1))).toBeUndefined();
	expect(adapterOff(pairs)).toBeCloseTo(0.2);
	expect(adapterOff([])).toBeUndefined();
});

it('says a range that both makers’ tables and the adapter’s tenths allow', () => {
	expect(fullness(12.9)).toEqual([90, 100]);
	expect(fullness(12.6)).toEqual([65, 90]);
	expect(fullness(12.0)).toEqual([10, 45]);
	expect(fullness(11)).toEqual([0, 0]);
	for (let volts = 11; volts < 13.2; volts += 0.05) {
		const [low, high] = fullness(volts);
		expect(low).toBeLessThanOrEqual(high);
		expect(fullness(volts + 0.05)[0]).toBeGreaterThanOrEqual(low);
	}
});

it('gives a percentage only for a rested battery and a checked adapter', () => {
	const rested = { at: 10, mv: 12_800, sinceCar: 5 * hour };
	expect(restingOf([rested])).toEqual([{ at: 10, volts: 12.8, since: 5 * hour, full: undefined }]);
	const [known] = restingOf([...pairs, rested]);
	expect(known.volts).toBeCloseTo(12.6);
	expect(known.full).toEqual([65, 90]);
	expect(restingOf([...pairs, { ...rested, sinceCar: 3 * hour }])[0].full).toBeUndefined();
	// Charging, on, or nobody knows since when.
	const others = [
		{ ...rested, mv: 14_600 },
		{ ...rested, sinceCar: 0 },
		{ at: 1, mv: 12_600 }
	];
	expect(restingOf(others)).toEqual([]);
});

const four = { accessory: 12.4, on: 12.1, load: 11.4, ready: 14.2 };
const row = '12.4v then 12.1v then 11.4v then 14.2v';
it('reads a check’s comment when it’s sure, and otherwise nothing', () => {
	for (const clear of [
		`${row}\nMore words`,
		'12,4 V, then 12,1 V, then 11,4 V, then 14,2 V',
		'Acc: 12.4 V. On: 12.1 V. Everything on: 11.4 V. READY: 14.2 V, later 14.4 V.',
		'On 1: 12.4V. On 2: 12.1V (a lamp was on, 11.9V). Appliances on: 11.4V. Engine on: 14.2V, then 14.5V.'
	])
		expect(voltsIn(clear), clear).toEqual(four);
	for (const odd of [
		'All good',
		'12.4 V',
		'About 12 volts, it seems',
		'12.4v then 12.1v',
		// The wrong way round, two of the same, a stranger, and one that can't be.
		'14.2v then 11.4v then 12.1v then 12.4v',
		'On: 12.1 V. On: 11.9 V. READY: 14.2 V.',
		'Banana: 12.1 V. READY: 14.2 V.',
		'On: 2.1 V. READY: 14.2 V.'
	])
		expect(voltsIn(odd), odd).toBeUndefined();
});

it('takes the CRM’s own numbers over the words, and only from battery checks', () => {
	const category = 'service/12V battery check';
	const readings = [{ key: 'battery_12v_load', value: 11.1 }, { key: 'odd' }];
	const checks = ownChecks(
		crmCar({
			service: [
				{ on: '2026-03-01', category, comment: row, readings },
				{ on: '2025-03-01', category, comment: 'fine' },
				{ on: '2024-03-01', category: 'service/hybrid battery check', comment: row }
			]
		})
	);
	expect(checks.map(({ on, volts }) => [on, volts])).toEqual([
		['2025-03-01', undefined],
		['2026-03-01', { load: 11.1 }]
	]);
	expect(ownChecks(undefined)).toEqual([]);
});

it('puts a chart’s words at round places', () => {
	expect(valueTicks(12.1, 14.7).ticks.map((it) => +it.toFixed(3))).toEqual([13, 14]);
	expect(valueTicks(-21, 19).ticks.map((it) => it + 0)).toEqual([-20, -10, 0, 10]);
	expect(valueTicks(25.31, 25.62).decimals).toBe(1);
	expect(valueTicks(0.01, 0.06).decimals).toBe(2);
	expect(valueTicks(5, 5).ticks.length).toBeGreaterThan(0);
	const from = new Date(2026, 2, 3, 8, 7).getTime();
	const texts = (span: number) => timeTicks(from, from + span, 5).map(({ text }) => text);
	expect(texts(0.6 * hour)).toEqual(['08:10', '08:20', '08:30', '08:40']);
	expect(texts(30 * 24 * hour)[0]).toMatch(/^03-\d\d$/);
	expect(texts(360 * 24 * hour)).toContain('2027');
	for (const days of [0, 0.04, 1.9, 2.1, 119, 121, 3000, 40_000])
		expect(texts(days * 24 * hour).length, `${days} days`).toBeLessThanOrEqual(7);
});

it('breaks a line where nothing was known', () => {
	const points = [{ at: 0, value: 1 }, { at: 1, value: 2 }, { at: 2 }, { at: 3, value: 3 }];
	const same = (it: number) => it;
	expect(pathOf(points, same, same)).toBe('M0.0 1.0L1.0 2.0M3.0 3.0h.01');
	expect(nearestAt([1, 5, 9], 6)).toBe(5);
});
