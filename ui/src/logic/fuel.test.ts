import { describe, expect, it } from 'vitest';
import type { Fueling } from './crm';
import {
	consumptionPoints,
	nearest,
	priceScale,
	scaleColor,
	scaleOf,
	seasonStops,
	smoothPath,
	yearStarts
} from './fuel';

const fueling = (on: string, more: Partial<Fueling> = {}): Fueling => ({
	on,
	liters: 30,
	currency: 'SEK',
	kmEstimated: false,
	...more
});

describe('the color scale', () => {
	const scale = scaleOf([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
	it('takes its marks from the history', () => {
		expect(scale).toEqual({ low: 10, mid: 50, high: 90 });
	});
	it('goes from green over yellow to red, and stays there', () => {
		const at = (value: number) => scaleColor(value, scale);
		expect(at(-5)).toBe(at(10));
		expect(at(10)).toBe('color-mix(in srgb, var(--scale-mid) 0%, var(--scale-low))');
		expect(at(30)).toBe('color-mix(in srgb, var(--scale-mid) 50%, var(--scale-low))');
		expect(at(50)).toBe('color-mix(in srgb, var(--scale-high) 0%, var(--scale-mid))');
		expect(at(500)).toBe('color-mix(in srgb, var(--scale-high) 100%, var(--scale-mid))');
	});
	it('has no color without enough history, or without a difference', () => {
		expect(scaleOf([1, 2, undefined, 3, 4])).toBeUndefined();
		expect(scaleOf([5, 5, 5, 5, 5, 5])).toBeUndefined();
		expect(scaleColor(5, undefined)).toBeUndefined();
	});
	it('compares prices within a currency', () => {
		const prices = [1, 2, 3, 4, 5].map((pricePerLiter) => fueling('2026-01-01', { pricePerLiter }));
		const other = fueling('2026-01-01', { pricePerLiter: 900, currency: 'HUF' });
		expect(priceScale([...prices, other], 'SEK')?.mid).toBe(3);
		expect(priceScale([...prices, other], 'HUF')).toBeUndefined();
	});
});

describe('the curve', () => {
	it('puts each value between its two fuelings, oldest first', () => {
		const points = consumptionPoints([
			fueling('2026-01-21', { consumption: 6 }),
			fueling('2026-01-11'),
			fueling('2026-01-01', { consumption: 5 })
		]);
		expect(points).toEqual([
			{ from: '2026-01-11', on: '2026-01-21', at: Date.UTC(2026, 0, 16), value: 6 }
		]);
	});
	it('finds the nearest one', () => {
		const points = [1, 5, 9].map((at) => ({ from: '', on: '', at, value: at }));
		expect(nearest(points, 6).value).toBe(5);
		expect(nearest(points, 99).value).toBe(9);
	});
	it('covers the seasons in order, past both ends', () => {
		const [from, to] = [Date.UTC(2025, 5, 1), Date.UTC(2026, 1, 1)];
		const stops = seasonStops(from, to).map(({ at }) => at);
		expect(stops).toEqual(stops.toSorted((a, b) => a - b));
		expect(stops[0]).toBeLessThan(from);
		expect(stops.at(-1)).toBeGreaterThan(to);
		expect(yearStarts(from, to)).toEqual([{ year: 2026, at: Date.UTC(2026, 0) }]);
	});
	it('draws a smooth line that stays flat at a peak', () => {
		expect(smoothPath([])).toBe('');
		expect(
			smoothPath([
				[0, 0],
				[3, 9],
				[6, 0]
			])
		).toBe('M0.0 0.0C1.0 3.0 2.0 9.0 3.0 9.0C4.0 9.0 5.0 3.0 6.0 0.0');
	});
});
