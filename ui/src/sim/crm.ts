/** Dev only: a made-up CRM. No entry, price, or comment in here is anyone's. */
import type { Crm } from '../bridge';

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
			last: { on: on(-300), km: 366_000 },
			next: { on: on(430), days_left: 430 },
			cost_estimate: 900
		}),
		item('engine air filter', 'ok', 'calm', {
			action: 'replace',
			last: { on: on(-200), km: 370_000, km_estimated: true },
			next: { on: on(500), on_estimated: true, km: 400_000, days_left: 500, km_left: 19_877 },
			cost_estimate: 250
		}),
		item('spark plugs', 'no_record', 'calm', { action: 'replace', cost_estimate: 2000 }),
		item('winter tires', 'off', 'calm')
	];
	const urgent = [
		item('inspection', 'overdue', 'bad', {
			last: { on: on(-436), km: 361_000 },
			next: { on: on(-12), days_left: -12 },
			cost_estimate: 600
		}),
		item('oil change', 'soon', 'warn', {
			action: 'replace',
			last: { on: on(-340), km: 365_700 },
			next: { on: on(20), on_estimated: true, km: 380_700, days_left: 20, km_left: 577 },
			cost_estimate: 1500
		}),
		item('hybrid battery fan filter', 'soon', 'warn', {
			action: 'check',
			last: { on: on(-355), km: 365_000, km_estimated: true },
			next: { on: on(10), days_left: 10, km: 390_000, km_left: 9877 },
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
		km: i === 3 ? undefined : 379_000 - i * 1900,
		km_estimated: i % 4 === 2,
		category: i === 1 ? 'legal/inspection' : `service/${kinds[i % kinds.length]}`,
		comment: comments ? words[i % words.length] : undefined,
		cost: i === 2 ? 0 : i % 5 === 4 ? undefined : 180.5 + ((i * 737) % 4100),
		currency: 'SEK'
	}));
	const fuelings = Array.from({ length: 70 }, (_, i) => {
		const liters = 28 + ((i * 7.3) % 12);
		const price = 17 + ((i * 1.7) % 3);
		const month = new Date(now - (12 + i * 13) * day).getUTCMonth();
		const cold = Math.cos((month / 12) * 2 * Math.PI);
		return {
			on: on(-6 - i * 13),
			km: 379_800 - i * 610,
			km_estimated: i % 6 === 5,
			liters,
			price_per_liter: i === 4 ? undefined : price,
			total: i === 4 ? undefined : liters * price,
			currency: 'SEK',
			consumption: i % 5 === 2 ? undefined : 5.3 + cold * 0.8 + ((i * 0.37) % 0.8)
		};
	});
	const year = new Date(now).getFullYear();
	return {
		generated_at: new Date(now).toISOString(),
		odometer: { km: 380_123, estimated: true, read_on: on(-1) },
		maintenance: due ? [...urgent, ...fine] : fine,
		service,
		fuelings,
		summary: {
			consumption: 5.4,
			per_km: [{ currency: 'SEK', total: 2.1, fuel: 0.97 }],
			categories: [
				['fuel', 41_000],
				['insurance', 11_200],
				['service/tires', 8400],
				['tax', 3600],
				['service/oil change', 2950.5],
				['parking', 840]
			].map(([category, amount]) => ({ category, amount, currency: 'SEK' })),
			years: [
				{
					year: `${year - 2}`,
					km: 9200,
					liters: 505,
					consumption: 5.5,
					costs: [{ currency: 'SEK', total: 21_300, fuel: 9100 }]
				},
				{
					year: `${year - 1}`,
					km: 16_100,
					liters: 870,
					consumption: 5.4,
					costs: [{ currency: 'SEK', total: 33_400, fuel: 15_600 }]
				},
				{
					year: `${year}`,
					km: 14_800,
					liters: 785,
					consumption: 5.3,
					costs: [{ currency: 'SEK', total: 29_800, fuel: 14_100 }]
				}
			]
		}
	};
}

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
		case 'crm-fine':
			return { ...fresh, car: answer(now, { due: false }) };
		case 'crm-long':
			return { ...fresh, car: answer(now, { long: true }) };
		case 'crm-quiet':
			return { ...fresh, car: answer(now, { comments: false }) };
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
