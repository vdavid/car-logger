import { describe, expect, it } from 'vitest';
import type { FuelCount } from '../bridge';
import type { Fueling } from './crm';
import {
	averageOf,
	litersAt,
	nextMeter,
	noMeter,
	nowOf,
	nowText,
	restFacts,
	resultOf,
	seasonScale,
	tankOf,
	targetOf,
	tripConsumption,
	usualBy,
	type Meter
} from './consumption';
import type { Trip } from './trips';

const start = 1_798_473_600_000;

/** Drives on: for so many seconds, at this speed, burning this many liters an hour. */
function drive(
	meter: Meter,
	seconds: number,
	{ kmh, lh, rpm }: { kmh: number; lh: number; rpm?: number }
): Meter {
	let { km, liters, ts } = meter.samples.at(-1) ?? { km: 5, liters: 0.3, ts: start };
	for (let i = 0; i < seconds; i++) {
		ts += 1000;
		km += kmh / 3600;
		liters += lh / 3600;
		meter = nextMeter(meter, 'a', { km, liters, ts }, rpm);
	}
	return meter;
}
const at = (meter: Meter) => meter.samples.at(-1)!.ts;
const now = (meter: Meter) => nowOf(meter, at(meter));

describe('right now', () => {
	const cruising = drive(noMeter, 30, { kmh: 60, lh: 3, rpm: 1700 });
	it('is liters per 100 km on the road, and per hour when slow or standing', () => {
		expect(now(cruising)).toMatchObject({ kind: 'per-100-km', value: expect.closeTo(5, 5) });
		const idling = drive(cruising, 15, { kmh: 0, lh: 1.1, rpm: 1290 });
		expect(now(idling)).toMatchObject({ kind: 'per-hour', value: expect.closeTo(1.1, 5) });
	});
	it('says the engine is off, at once, and never zero', () => {
		const electric = drive(cruising, 1, { kmh: 60, lh: 0, rpm: 0 });
		expect(now(electric)).toEqual({ kind: 'off' });
		expect(nowText({ kind: 'off' })).toEqual({ value: 'Engine off' });
	});
	it('counts from the engine’s start, without the quiet before it', () => {
		const electric = drive(cruising, 20, { kmh: 60, lh: 0, rpm: 0 });
		expect(now(drive(electric, 1, { kmh: 60, lh: 6, rpm: 1700 }))).toBeUndefined();
		const on = drive(electric, 4, { kmh: 60, lh: 6, rpm: 1700 });
		expect(now(on)).toMatchObject({ value: expect.closeTo(10, 5) });
	});
	it('doesn’t flip its unit around one speed', () => {
		const at16 = { kmh: 16, lh: 1, rpm: 1300 };
		expect(drive(cruising, 30, at16).slow).toBe(false);
		expect(drive(drive(cruising, 15, { ...at16, kmh: 3 }), 30, at16).slow).toBe(true);
	});
	it('is unknown without the engine speed, when it’s old, and on another trip', () => {
		expect(now(drive(noMeter, 30, { kmh: 60, lh: 3 }))).toBeUndefined();
		expect(nowOf(cruising, at(cruising) + 11_000)).toBeUndefined();
		const sample = cruising.samples.at(-1)!;
		expect(
			nextMeter(cruising, 'b', { ...sample, ts: sample.ts + 1000 }, 1700).samples
		).toHaveLength(1);
		expect(
			nextMeter(cruising, 'a', { ...sample, ts: sample.ts + 60_000 }, 1700).samples
		).toHaveLength(1);
		expect(nextMeter(cruising, 'a', undefined, 1700)).toBe(noMeter);
	});
	it('stays the same object while nothing new was counted', () => {
		expect(nextMeter(cruising, 'a', cruising.samples.at(-1), 1700)).toBe(cruising);
	});
	it('comes in halves, and never pretends at the top', () => {
		expect(nowText({ kind: 'per-100-km', value: 4.63 }).value).toBe('4.5');
		expect(nowText({ kind: 'per-100-km', value: 11.6 }).value).toBe('12');
		expect(nowText({ kind: 'per-100-km', value: 58 }).value).toBe('30+');
		expect(nowText({ kind: 'per-hour', value: 1.1 })).toEqual({ value: '1.0', unit: 'l/h' });
	});
});

describe('where the average goes', () => {
	const even = drive(noMeter, 30, { kmh: 60, lh: 3.6, rpm: 1700 });
	it('falls on the battery, and rises with a heavy foot', () => {
		expect(even.trend).toBe('steady');
		expect(drive(even, 15, { kmh: 60, lh: 0, rpm: 0 }).trend).toBe('falling');
		expect(drive(even, 15, { kmh: 60, lh: 12, rpm: 3000 }).trend).toBe('rising');
	});
});

describe('averages', () => {
	it('wait for the first km', () => {
		expect(averageOf(0.09, 0.9)).toBeUndefined();
		expect(averageOf(0.3, 5)).toBeCloseTo(6);
		expect(averageOf(undefined, 5)).toBeUndefined();
	});
	const tank = { on: '2026-12-23', km: 400, countedKm: 390, liters: 22 };
	const count = (more: object): FuelCount => ({ checked: true, tank: { ...tank, ...more } });
	it('since the refuel are for the counted km, and say when some are missing', () => {
		expect(tankOf(count({}))).toMatchObject({ value: expect.closeTo(5.64, 2), counted: undefined });
		expect(tankOf(count({ countedKm: 300 }))).toMatchObject({ counted: 75, sure: false });
		expect(tankOf(count({ countedKm: 330 }))).toMatchObject({ counted: 83, sure: true });
	});
	it('since the refuel are none with too little counted', () => {
		expect(tankOf(count({ countedKm: 150 }))).toBeUndefined();
		expect(tankOf(count({ km: 12, countedKm: 12 }))).toBeUndefined();
		expect(tankOf(undefined)).toBeUndefined();
	});
	it('compare a tank with the same season of any year', () => {
		const tanks = (month: string, base: number) =>
			[2023, 2024, 2025].flatMap((year) =>
				['05', '20'].map((day, i) => ({
					on: `${year}-${month}-${day}`,
					consumption: base + i / 10 + (year - 2023) / 7
				}))
			) as Fueling[];
		const log = [...tanks('01', 6.3), ...tanks('07', 4.8)];
		expect(seasonScale(log, Date.parse('2026-12-29'))?.mid).toBeGreaterThan(6.2);
		expect(seasonScale(log, Date.parse('2026-07-01'))?.mid).toBeLessThan(5.3);
		expect(seasonScale(log, Date.parse('2026-10-05'))).toBeUndefined();
	});
});

/** `foot` 1 burns 5 liters per 100 km, after 0.1 l for the first km. */
const trip = (id: string, km: number, foot: number, more: Partial<Trip> = {}): Trip => ({
	id,
	startedAt: start,
	endedAt: start + 600_000,
	startKm: 100,
	endKm: 100 + km,
	movingMs: 1000,
	electricMs: 500,
	running: false,
	fuelKm: km,
	drivenKm: km,
	fuelL: 0.1 + 0.05 * km * foot,
	marks: [1, 2, 5, 10, 20].filter((at) => at <= km).map((at) => [at, 0.1 + 0.05 * at * foot]),
	outsideC: 4,
	coolantStartC: 8,
	...more
});
const past = [0.8, 0.9, 1, 1.1, 1.2].map((foot, i) => trip(`p${i}`, 8, foot));
const running = trip('now', 2, 1, { running: true, endedAt: undefined });

describe('like with like', () => {
	it('knows what a trip had burned on the way', () => {
		expect(litersAt(past[2], 5)).toBeCloseTo(0.35);
		expect(litersAt(past[2], 3.5)).toBeCloseTo(0.275);
		expect(litersAt(past[2], 9)).toBeUndefined();
	});
	it('compares with others after the same distance, so a cold start isn’t bad news', () => {
		const early = usualBy(past, running, 2)!.value;
		const late = usualBy(past, running, 8)!.value;
		expect(early).toBeCloseTo(10);
		expect(late).toBeCloseTo(6.25);
	});
	it('leaves out other weather, other starts, and trips with holes', () => {
		const odd = [
			trip('warm', 8, 1, { coolantStartC: 70 }),
			trip('summer', 8, 1, { outsideC: 24 }),
			trip('holes', 8, 1, { fuelKm: 5 }),
			trip('unknown', 8, 1, { outsideC: undefined })
		];
		expect(usualBy([...past.slice(1), ...odd], running, 2)).toBeUndefined();
		expect(usualBy([...past, ...odd], running, 2)?.count).toBe(5);
	});
	it('never drives against a tank with a big hole', () => {
		const holey = { value: 3.3, on: '2026-12-23', km: 300, liters: 5, sure: false };
		expect(targetOf([], running, 6, holey)).toBeUndefined();
		expect(restFacts(holey, undefined, undefined, true)).toEqual([]);
	});
	it('falls back to the tank, and says why it’s high before that', () => {
		const tank = { value: 5.6, on: '2026-12-23', km: 300, liters: 17, sure: true };
		expect(targetOf(past, running, 2, tank)?.kind).toBe('usual');
		expect(targetOf([], running, 2, tank)).toEqual({ kind: 'cold' });
		expect(targetOf([], { ...running, coolantStartC: 70 }, 2, tank)).toBeUndefined();
		expect(targetOf([], running, 6, tank)).toEqual({ kind: 'tank', value: 5.6 });
		expect(targetOf([], running, 6, undefined)).toBeUndefined();
	});
});

describe('after the drive', () => {
	it('needs the fuel of nearly the whole way', () => {
		expect(tripConsumption(trip('a', 8, 1))).toBeCloseTo(6.25);
		expect(tripConsumption(trip('a', 8, 1, { fuelKm: 5 }))).toBeUndefined();
		expect(tripConsumption(trip('a', 8, 1, { fuelKm: undefined }))).toBeUndefined();
		expect(tripConsumption(trip('a', 8, 1, { drivenKm: undefined }))).toBeUndefined();
		// 1.8 km on the battery of a trip whose engine told nothing.
		expect(tripConsumption(trip('a', 3, 1, { fuelKm: 1.8, fuelL: 0 }))).toBeUndefined();
		// The adapter was gone for half of it.
		expect(tripConsumption(trip('a', 16, 1, { fuelKm: 8, drivenKm: 8 }))).toBeUndefined();
		expect(resultOf(trip('a', 8, 1, { fuelL: undefined }), past)).toBeUndefined();
	});
	it('stands next to the usual and the lowest of trips about as long', () => {
		const result = resultOf(trip('a', 9, 0.9), [...past, trip('long', 90, 0.5)])!;
		expect(result.usual?.value).toBeCloseTo(6.25);
		expect(result.best).toBeCloseTo(5.25);
		expect(resultOf(trip('a', 30, 1), past)?.usual).toBeUndefined();
	});
	const reasons = (more: Partial<Trip>) =>
		Object.fromEntries(resultOf(trip('a', 8, 1, more), past)!.reasons.map((it) => [it.what, it]));
	it('says what the engine being off did only when it’s unusual', () => {
		expect(reasons({ electricMs: 700 })['engine-off']).toMatchObject({
			value: '70%',
			note: 'usually 50%',
			effect: 'less'
		});
		expect(reasons({ electricMs: 520 })['engine-off'].effect).toBeUndefined();
	});
	it('never praises braking', () => {
		const { braking } = reasons({ regenKwh: 0.31 });
		expect(braking).toEqual({ what: 'braking', value: '0.31 kWh', note: 'worth about 0.1 l' });
	});
	it('knows a cold engine, and a battery that ended fuller or emptier', () => {
		expect(reasons({ warmKm: 2.6 }).start).toMatchObject({
			note: 'warm after 2.6 km',
			effect: 'more'
		});
		expect(reasons({ coolantStartC: 70 }).start.effect).toBeUndefined();
		expect(reasons({ socStart: 60, socEnd: 45 }).battery.effect).toBe('less');
		expect(reasons({ socStart: 45, socEnd: 60 }).battery.effect).toBe('more');
		expect(reasons({ socStart: 50, socEnd: 51 }).battery).toBeUndefined();
	});
});

describe('at a red light', () => {
	it('shows only what’s known', () => {
		expect(restFacts(undefined, undefined, undefined, true)).toEqual([]);
		const tank = { value: 5.62, on: '2026-12-23', km: 300, liters: 17, sure: true };
		expect(restFacts(tank, undefined, undefined, false)[0].label).toBe('Since refuel, estimated');
		const facts = restFacts(tank, { low: 5, mid: 6, high: 7 }, running, true);
		expect(facts.map(({ label, value }) => [label, value])).toEqual([
			['Since refuel', '5.6'],
			['Electric', '50']
		]);
		expect(facts[0].color).toBeTruthy();
	});
});
