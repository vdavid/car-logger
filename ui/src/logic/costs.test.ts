import { describe, expect, it } from 'vitest';
import { breakdownOf, partOf } from './costs';
import { crmCar, type CrmCar } from './crm';

/** Made up. 10,000 km for 20,000 kr. */
const answer = (more: object = {}) => ({
	generated_at: '2026-03-10T12:00:00Z',
	maintenance: [],
	service: [
		{ on: '2026-01-05', category: 'service/oil change', cost: 700, currency: 'SEK' },
		{ on: '2025-10-01', category: 'service/tires', comment: 'Four', cost: 5000, currency: 'SEK' },
		{ on: '2025-10-01', category: 'service/wheel alignment', cost: 1000, currency: 'SEK' },
		{ on: '2025-09-01', category: 'service/tire wear check', cost: 0, currency: 'SEK' },
		{ on: '2020-09-01', category: 'service/tires', comment: 'A former owner', currency: 'SEK' }
	],
	fuelings: [
		{ on: '2026-01-02', liters: 30, total: 4000, currency: 'SEK' },
		{ on: '2025-06-02', liters: 31.25, total: 5000, currency: 'SEK' }
	],
	summary: {
		per_km: [{ currency: 'SEK', total: 2, fuel: 0.9 }],
		categories: [
			{ category: 'fuel', amount: 9000, currency: 'SEK' },
			{ category: 'service/tires', amount: 5000, currency: 'SEK' },
			{ category: 'legal/insurance', amount: 3000, currency: 'SEK' },
			{ category: 'usage/parking', amount: 1000, currency: 'SEK' },
			{ category: 'service/wheel alignment', amount: 1000, currency: 'SEK' },
			{ category: 'service/oil change', amount: 700, currency: 'SEK' },
			{ category: 'usage/parking penalty', amount: 300, currency: 'SEK' }
		],
		years: [
			{ year: '2025', km: 8000, costs: [{ currency: 'SEK', total: 14_000, fuel: 5000 }] },
			{ year: '2026', km: 2000, costs: [{ currency: 'SEK', total: 6000, fuel: 4000 }] }
		]
	},
	...more
});
const summary = (more: object) => answer({ summary: { ...answer().summary, ...more } });
const of = (from: object, currency = 'SEK') => breakdownOf(crmCar(from) as CrmCar, currency);

describe('what a km costs', () => {
	it('has parts that add up to the total, the biggest first', () => {
		const { parts, km, amount, total, since, unexplained } = of(answer())!;
		expect({ km, amount, total, since, unexplained }).toEqual({
			km: 10_000,
			amount: 20_000,
			total: 2,
			since: '2025',
			unexplained: 0
		});
		expect(parts.map(({ name, amount }) => [name, amount])).toEqual([
			['Fuel', 9000],
			['Tires', 6000],
			['Insurance', 3000],
			['Parking', 1300],
			['Service and repairs', 700]
		]);
		expect(parts.reduce((sum, { perKm }) => sum + perKm, 0)).toBeCloseTo(2);
		expect(parts.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1);
		expect(parts[0].perKm).toBeCloseTo(0.9);
	});
	it('says what is in a part, and which payments the phone has', () => {
		const [fuel, tires, insurance, parking, service] = of(answer())!.parts;
		expect(fuel.entries.map(({ name, amount }) => [name, amount])).toEqual([
			['30.0 l', 4000],
			['31.3 l', 5000]
		]);
		expect(tires.kinds).toEqual([
			{ name: 'Tires', amount: 5000 },
			{ name: 'Wheel alignment', amount: 1000 }
		]);
		// Nothing that was free, and nothing a former owner paid.
		expect(tires.entries.map(({ on, comment }) => [on, comment])).toEqual([
			['2025-10-01', 'Four'],
			['2025-10-01', undefined]
		]);
		expect([fuel, tires, service].map(({ beyond }) => beyond)).toEqual([0, 0, 0]);
		expect([insurance, parking].map(({ entries, beyond }) => [entries.length, beyond])).toEqual([
			[0, 3000],
			[0, 1300]
		]);
	});
	it('takes the years one by one, the newest first', () => {
		expect(of(answer())!.years).toEqual([
			{ year: '2026', km: 2000, amount: 6000, perKm: 3, fuelPerKm: 2 },
			{ year: '2025', km: 8000, amount: 14_000, perKm: 1.75, fuelPerKm: 0.625 }
		]);
		const unknown = summary({
			years: [{ year: '2025', costs: [{ currency: 'SEK', total: 14_000, fuel: 5000 }] }]
		});
		expect(of(unknown)!.years[0]).toMatchObject({ amount: 14_000, perKm: undefined });
		expect(of(unknown)!.km).toBe(10_000);
	});
	it('says what the parts don’t explain, and forgives the rounding', () => {
		const at = (total: number) =>
			of(summary({ per_km: [{ currency: 'SEK', total, fuel: 0.9 }] }))!.unexplained;
		expect(at(2.0005)).toBe(0);
		const rounded = summary({ per_km: [{ currency: 'SEK', total: 2.0005, fuel: 0.9 }] });
		expect(of(rounded)!.amount).toBe(20_000);
		expect(at(2.1)).toBeCloseTo(1000);
		expect(at(1.9)).toBeCloseTo(-1000);
	});
	it('counts the fuelings nobody priced', () => {
		const fuelings = [...answer().fuelings, { on: '2025-05-02', liters: 30, currency: 'SEK' }];
		expect(of(answer({ fuelings }))!.unpriced).toBe(1);
		expect(of(answer())!.unpriced).toBe(0);
	});
	it('keeps the currencies apart, and has nothing without a sum', () => {
		expect(of(answer(), 'EUR')).toBeUndefined();
		expect(of(summary({ categories: [] }))).toBeUndefined();
		const both = summary({
			categories: [
				...answer().summary.categories,
				{ category: 'usage/toll', amount: 50, currency: 'EUR' }
			],
			per_km: [...answer().summary.per_km, { currency: 'EUR', total: 0.005, fuel: 0 }]
		});
		expect(of(both, 'EUR')!.parts.map(({ name, amount }) => [name, amount])).toEqual([
			['Tolls', 50]
		]);
		expect(of(both)!.parts).toHaveLength(5);
	});
	it('has a plain name for every category, a new one too', () => {
		const categories = [
			'legal/failed inspection',
			'cleaning/car wash',
			'service/fixing',
			'other/accessories',
			'space/travel'
		];
		expect(categories.map(partOf)).toEqual([
			'Inspection',
			'Cleaning',
			'Service and repairs',
			'Other',
			'Other'
		]);
	});
});
