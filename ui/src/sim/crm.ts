/** Dev only: a made-up CRM. No entry, price, or comment in here is anyone's. */
import type { Crm } from '../bridge';
import { guides } from '../guides';

const hour = 60 * 60_000;
const day = 24 * hour;
const iso = (ts: number) => new Date(ts).toISOString().slice(0, 10);

const item = (name: string, state: string, tone: string, more: object = {}) => ({
	id: name,
	name,
	state,
	tone,
	currency: 'SEK',
	...more
});

function answer(now: number, { due = true, long = false, comments = true } = {}) {
	const on = (days: number) => iso(now + days * day);
	const fine = [
		item('brake fluid', 'ok', 'calm', {
			action: 'replace',
			last: { on: on(-300), km: 109_000 },
			next: { on: on(430), days_left: 430 },
			cost_estimate: 900
		}),
		item('engine air filter', 'ok', 'calm', {
			action: 'replace',
			last: { on: on(-200), km: 113_000, km_estimated: true },
			next: { on: on(500), on_estimated: true, km: 143_000, days_left: 500, km_left: 19_877 },
			cost_estimate: 250
		}),
		item('spark plugs', 'no_record', 'calm', { action: 'replace', cost_estimate: 2000 }),
		item('winter tires', 'off', 'calm')
	];
	const urgent = [
		item('inspection', 'overdue', 'bad', {
			last: { on: on(-436), km: 104_000 },
			next: { on: on(-12), days_left: -12 },
			cost_estimate: 600
		}),
		item('oil change', 'soon', 'warn', {
			action: 'replace',
			last: { on: on(-340), km: 108_700 },
			next: { on: on(20), on_estimated: true, km: 123_700, days_left: 20, km_left: 577 },
			cost_estimate: 1500
		}),
		item('hybrid battery fan filter', 'soon', 'warn', {
			action: 'check',
			last: { on: on(-355), km: 108_000, km_estimated: true },
			next: { on: on(10), days_left: 10, km: 133_000, km_left: 9877 },
			cost_estimate: 0
		})
	];
	const words = [
		'Placeholder comment about a small job. Took ten minutes.',
		'First line of a longer note, with [a link to a manual](https://example.com/manual_(2)).\nSecond line: the parts were fine, and nothing rattles any more.\nThird line: look at it again next year, since the rubber had some cracks, and the edge was worn on one side.\nFourth line: <b>not bold</b>.',
		undefined,
		'Done together with the wheels. ' +
			'This sentence is here to make the comment long enough to fold, and it says nothing about any car. '.repeat(
				3
			)
	];
	const kinds = ['oil change', 'tires', 'brakes', 'wipers', 'cabin filter', 'wheel alignment'];
	const service = Array.from({ length: long ? 170 : 14 }, (_, i) => ({
		on: on(-20 - i * 47),
		km: i === 3 ? undefined : 122_000 - i * 700,
		km_estimated: i % 4 === 2,
		category: i === 1 ? 'legal/inspection' : `service/${kinds[i % kinds.length]}`,
		comment: comments ? words[i % words.length] : undefined,
		// A former owner's have none.
		cost: i === 2 ? 0 : i % 5 === 4 || i > 13 ? undefined : 180.5 + ((i * 737) % 4100),
		currency: 'SEK'
	}));
	const fuelings = Array.from({ length: 70 }, (_, i) => {
		const liters = 28 + ((i * 7.3) % 12);
		const price = 17 + ((i * 1.7) % 3);
		const month = new Date(now - (12 + i * 13) * day).getUTCMonth();
		const cold = Math.cos((month / 12) * 2 * Math.PI);
		return {
			on: on(-6 - i * 13),
			km: 122_800 - i * 610,
			km_estimated: i % 6 === 5,
			liters,
			price_per_liter: i === 4 ? undefined : price,
			total: i === 4 ? undefined : liters * price,
			currency: 'SEK',
			consumption: i % 5 === 2 ? undefined : 5.3 + cold * 0.8 + ((i * 0.37) % 0.8)
		};
	});
	const year = new Date(now).getFullYear();
	/** Paid once a year, or over the year, and only as sums on the phone. */
	const others = [0, 1, 2].flatMap((ago) =>
		[
			['legal/insurance', 2900 + ago * 160],
			['legal/vehicle tax', 420],
			['usage/parking', 2100 - ago * 300],
			['usage/parking penalty', ago === 1 ? 900 : 0],
			['usage/toll', 380 + ago * 25],
			['cleaning/car wash', 1150]
		].map(([category, amount]) => ({ on: `${year - ago}-01-01`, category, amount }))
	) as { on: string; category: string; amount: number }[];
	const paid = [
		...others,
		...service.map(({ on, category, cost }) => ({ on, category, amount: cost ?? 0 })),
		...fuelings.map(({ on, total }) => ({ on, category: 'fuel', amount: total ?? 0 }))
	].filter(({ amount }) => amount);
	const sum = (from: typeof paid) =>
		Math.round(from.reduce((all, { amount }) => all + amount, 0) * 100) / 100;
	const fuelOf = (from: typeof paid) => sum(from.filter(({ category }) => category === 'fuel'));
	const km = [14_800, 16_100, 9200];
	const driven = km.reduce((all, one) => all + one);
	const perKm = (amount: number) => Math.round((amount / driven) * 1000) / 1000;
	return {
		generated_at: new Date(now).toISOString(),
		odometer: { km: 123_123, estimated: true, read_on: on(-1) },
		maintenance: due ? [...urgent, ...fine] : fine,
		service,
		fuelings,
		summary: {
			consumption: 5.4,
			per_km: [{ currency: 'SEK', total: perKm(sum(paid)), fuel: perKm(fuelOf(paid)) }],
			categories: [...new Set(paid.map(({ category }) => category))]
				.map((category) => ({
					category,
					amount: sum(paid.filter((it) => it.category === category)),
					currency: 'SEK'
				}))
				.sort((a, b) => b.amount - a.amount),
			years: [2, 1, 0].map((ago) => {
				const from = paid.filter(({ on }) => on.startsWith(`${year - ago}`));
				return {
					year: `${year - ago}`,
					km: km[ago],
					liters: km[ago] * 0.054,
					consumption: 5.3 + ago * 0.1,
					costs: [{ currency: 'SEK', total: sum(from), fuel: fuelOf(from) }]
				};
			})
		}
	};
}

/** Placeholder words, with everything that Markdown can do and a few things it may not. */
const placeholderNotes = `Placeholder notes, with **something bold** and [a link to a page](https://example.com/oil_(2)).

- First thing to get
- Second one, from https://example.org/shop
  - with a detail

## In this order
1. Warm up the engine
2. <b>This tag stays text</b>, and [this link](http://example.com) isn’t one`;
/** One item for each guide that the stills show. */
function withGuides(car: ReturnType<typeof answer>, now: number) {
	const known = new Set(car.maintenance.map(({ name }) => name));
	const more = guides
		.flatMap(({ items }) => items[0] ?? [])
		.filter((name) => !known.has(name))
		.map((name, i) =>
			item(name, 'ok', 'calm', {
				action: i % 2 ? 'check' : 'replace',
				last: { on: iso(now - (90 + i * 20) * day), km: 118_000 - i * 900 },
				next: { on: iso(now + (120 + i * 25) * day), days_left: 120 + i * 25 }
			})
		);
	const maintenance = [
		...car.maintenance.map((it) => ({
			...it,
			...(it.name === 'oil change' && { how_to: placeholderNotes, where_done: 'home' })
		})),
		...more,
		item('roof box', 'ok', 'calm', { how_to: placeholderNotes })
	];
	return { ...car, maintenance };
}
/** Checks of the 12 V battery in the two ways the app can read, and one it can't. One entry names a fault code. */
function withChecks(car: ReturnType<typeof answer>, now: number) {
	const check = (days: number, comment: string) => ({
		on: iso(now - days * day),
		km: undefined,
		km_estimated: false,
		category: 'service/12V battery check',
		comment,
		cost: 0,
		currency: 'SEK'
	});
	const named = {
		...check(30, 'Placeholder: a shop read the code P0A93 and topped up the coolant.'),
		category: 'service/fixing',
		cost: 450
	};
	const service = [
		check(
			9,
			'Acc: 12.1 V. On: 11.8 V. Everything on: 11.2 V. READY: 14.5 V. Placeholder words about the cold.'
		),
		named,
		check(130, '12.3v then 12.0v then 11.5v then 14.3v'),
		check(290, 'Looked fine, 12 and something'),
		...car.service
	];
	return { ...car, service };
}
/** An oil change, half done. */
export const simProgress = (name: string, now: number) =>
	name === 'crm-guides'
		? {
				'oil change': {
					guide: 'oil-change',
					since: iso(now),
					lastOn: iso(now - 340 * day),
					done: ['level-ground', 'car-off', 'cool', 'open-hood', 'cap-loose', 'chock-rear'],
					packed: ['parts/Engine oil', 'tools/Floor jack', 'tools/Gloves'],
					at: 'jack-front'
				}
			}
		: {};

/** By the scene's name. Every other scene has no CRM, like most people's. */
export function simCrm(name: string, now: number): Crm | undefined {
	const fresh = { fetchedAt: now - 4 * 60_000 };
	const offline = 'Can’t reach the CRM right now.';
	switch (name) {
		case 'crm-due':
		case 'crm-snoozed':
		case 'crm-asleep':
		case 'crm-no-dot':
		case 'crm-driving':
			return { ...fresh, car: answer(now) };
		case 'fuel-parked':
		case 'fuel-away':
		case 'fuel-light':
		case 'fuel-light-engine':
		case 'crm-fine':
			return { ...fresh, car: answer(now, { due: false }) };
		case 'crm-long':
			return { ...fresh, car: answer(now, { long: true }) };
		case 'history-year':
		case 'history-faults':
		case 'history-one':
			return { ...fresh, car: withChecks(answer(now, { due: false }), now) };
		case 'crm-quiet':
			return { ...fresh, car: answer(now, { comments: false }) };
		case 'crm-guides':
			return { ...fresh, car: withGuides(answer(now), now) };
		case 'crm-old':
			return { fetchedAt: now - 9 * day, problem: offline, car: answer(now - 9 * day) };
		case 'crm-empty':
			return { problem: offline };
	}
	return undefined;
}

/** What has a dot while nothing is snoozed. */
export function simBad(name: string): string[] {
	const car = simCrm(name, Date.now())?.car as { maintenance: { id: string; tone: string }[] };
	return car?.maintenance.filter(({ tone }) => tone === 'bad').map(({ id }) => id) ?? [];
}
/** Snoozed from the start. */
export const simSnoozed = (name: string) =>
	({
		'crm-snoozed': ['inspection'],
		'crm-asleep': ['inspection', 'oil change', 'hybrid battery fan filter']
	})[name] ?? [];
