/**
 * What a kilometer costs, taken apart. The CRM's `per_km.total` is all its categories over the km he has driven, and its years
 * split both. So the parts add up to the total by themselves. Where they ever don't, the page says so.
 */
import { categoryName, type CrmCar } from './crm';

export interface CostEntry {
	on: string;
	name: string;
	comment?: string;
	amount: number;
}
export interface CostPart {
	name: string;
	amount: number;
	perKm: number;
	/** Of the total, 0 to 1. */
	share: number;
	/** What's in it, when that's more than one thing. The biggest first. */
	kinds: { name: string; amount: number }[];
	/** Newest first. Without what was free. */
	entries: CostEntry[];
	/** The part of `amount` that no entry on the phone explains. */
	beyond: number;
}
export interface CostYear {
	year: string;
	km?: number;
	amount: number;
	perKm?: number;
	fuelPerKm?: number;
}
export interface Breakdown {
	currency: string;
	/** Per km. */
	total: number;
	/** All of it, in money. */
	amount: number;
	km: number;
	/** The first year it counts. */
	since?: string;
	parts: CostPart[];
	/** Newest first. */
	years: CostYear[];
	/** What the parts leave over of the total, in money. Below zero, they're more than the total. */
	unexplained: number;
	/** Fuelings without a price, so without their share in this. */
	unpriced: number;
}

const tires = [
	'service/tires',
	'service/wheel alignment',
	'service/switch to summer tires',
	'service/switch to winter tires',
	'service/tire pressure check',
	'service/tire wear check'
];
const names: Record<string, string> = {
	fuel: 'Fuel',
	'legal/insurance': 'Insurance',
	'legal/vehicle tax': 'Vehicle tax',
	'legal/inspection': 'Inspection',
	'legal/failed inspection': 'Inspection',
	'usage/parking': 'Parking',
	'usage/parking penalty': 'Parking',
	'usage/toll': 'Tolls',
	...Object.fromEntries(tires.map((category) => [category, 'Tires']))
};
const groups: Record<string, string> = {
	service: 'Service and repairs',
	cleaning: 'Cleaning'
};
/** Plain enough for a list of ten. A category nobody knows here is still counted. */
export const partOf = (category: string) =>
	names[category] ?? groups[category.split('/')[0]] ?? 'Other';

const sum = <T>(items: T[], amount: (item: T) => number) =>
	items.reduce((total, item) => total + amount(item), 0);

function entriesOf(car: CrmCar, currency: string, part: string): CostEntry[] {
	const entries =
		part === 'Fuel'
			? car.fuelings.map(({ on, liters, total, currency }) => ({
					on,
					name: `${liters.toFixed(1)} l`,
					comment: undefined,
					amount: total ?? 0,
					currency
				}))
			: car.service
					.filter(({ category }) => partOf(category) === part)
					.map(({ on, category, comment, cost, currency }) => ({
						on,
						name: categoryName(category),
						comment,
						amount: cost ?? 0,
						currency
					}));
	return entries
		.filter((entry) => entry.currency === currency && entry.amount !== 0)
		.map(({ on, name, comment, amount }) => ({ on, name, comment, amount }));
}

/** Undefined when there's nothing to take apart. */
export function breakdownOf(car: CrmCar, currency: string): Breakdown | undefined {
	const total = car.perKm.find((cost) => cost.currency === currency)?.total;
	const categories = car.categories.filter((it) => it.currency === currency && it.amount !== 0);
	const paid = sum(categories, (it) => it.amount);
	if (!total || paid <= 0) return undefined;
	const driven = sum(car.years, ({ km }) => km ?? 0);
	/** Without any km, the total says how many there were. */
	const km = driven > 0 ? driven : paid / total;
	const left = total * km - paid;
	// The CRM rounds the total to a tenth of an öre, and that times the km is a few kronor.
	const unexplained = Math.abs(left) <= 0.0006 * km + 1 ? 0 : left;
	const amount = paid + unexplained;

	const byName = new Map<string, typeof categories>();
	for (const it of categories) {
		const name = partOf(it.category);
		byName.set(name, [...(byName.get(name) ?? []), it]);
	}
	const parts = [...byName].map(([name, inside]): CostPart => {
		const inPart = sum(inside, (it) => it.amount);
		const entries = entriesOf(car, currency, name);
		const beyond = inPart - sum(entries, (entry) => entry.amount);
		return {
			name,
			amount: inPart,
			perKm: inPart / km,
			share: inPart / amount,
			kinds:
				inside.length > 1
					? inside
							.map((it) => ({ name: categoryName(it.category), amount: it.amount }))
							.sort((a, b) => b.amount - a.amount)
					: [],
			entries,
			beyond: Math.abs(beyond) < 1 ? 0 : beyond
		};
	});
	return {
		currency,
		total,
		amount,
		km,
		since: car.years[0]?.year,
		parts: parts.sort((a, b) => b.amount - a.amount),
		years: car.years
			.flatMap(({ year, km, costs }): CostYear[] => {
				const cost = costs.find((it) => it.currency === currency);
				if (!cost) return [];
				const per = (money?: number) => (km && money !== undefined ? money / km : undefined);
				return [
					{ year, km, amount: cost.total, perKm: per(cost.total), fuelPerKm: per(cost.fuel) }
				];
			})
			.reverse(),
		unexplained,
		unpriced: car.fuelings.filter((it) => it.currency === currency && it.total === undefined).length
	};
}
