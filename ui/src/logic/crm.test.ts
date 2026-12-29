import { describe, expect, it } from 'vitest';
import {
	categoryName,
	commentText,
	copyAge,
	costText,
	crmCar,
	hasFuel,
	isLong,
	itemNote,
	itemText,
	kmText,
	money,
	snoozeText,
	sortItems,
	splitSnoozed,
	type CrmCar
} from './crm';

const now = new Date(2026, 2, 10, 15).getTime();
const hour = 60 * 60_000;
const answer = (more: object = {}) => ({
	generated_at: '2026-03-10T12:00:00Z',
	odometer: { km: 123456, estimated: false, read_on: '2026-03-10' },
	maintenance: [],
	service: [],
	fuelings: [],
	summary: { per_km: [], categories: [], years: [] },
	...more
});
const read = (more: object = {}) => crmCar(answer(more)) as CrmCar;
const left = (next: object, more: object = {}, at = now) => {
	const car = read({
		maintenance: [{ name: 'oil change', state: 'soon', tone: 'warn', next, currency: 'SEK' }],
		...more
	});
	return itemText(car.maintenance[0], car, at);
};

describe('reading the answer', () => {
	it('gives nothing without one', () => {
		for (const odd of [undefined, null, 'text', 7, []]) expect(crmCar(odd)).toBeUndefined();
	});
	it('leaves out what it can’t use, and ignores what it doesn’t know', () => {
		const car = read({
			surprise: 1,
			maintenance: [null, 4, { state: 'soon' }, { name: 'belt', tone: 'purple', state: 'new' }],
			service: [
				{ on: '2026-01-02', category: 'service/wash', comment: 5, cost: '12', currency: 'SEK' },
				{ on: 'yesterday', category: 'service/wash' },
				{ on: '2026-01-02' }
			],
			fuelings: [
				{ on: '2026-01-02', liters: 'many' },
				{ on: '2026-01-02', liters: 30, total: NaN }
			],
			summary: null
		});
		expect(car.maintenance).toMatchObject([{ name: 'belt', tone: 'calm' }]);
		expect(car.service).toHaveLength(1);
		expect(car.service[0]).toMatchObject({ comment: undefined, cost: undefined });
		expect(car.fuelings).toMatchObject([{ liters: 30, total: undefined }]);
		expect(car.years).toEqual([]);
		expect(crmCar({})).toMatchObject({ service: [], maintenance: [] });
	});
	it('has a fuel view only with something in it', () => {
		expect(hasFuel(undefined)).toBe(false);
		expect(hasFuel(read())).toBe(false);
		expect(hasFuel(read({ fuelings: [{ on: '2026-01-02', liters: 30 }] }))).toBe(true);
	});
});

describe('what’s due', () => {
	it('comes first in the CRM’s order, with anything it colored', () => {
		const item = (name: string, state: string, tone: string) => ({ name, state, tone });
		const { due, rest } = sortItems(
			read({
				maintenance: [
					item('a', 'ok', 'calm'),
					item('b', 'overdue', 'calm'),
					item('c', 'no_record', 'warn'),
					item('d', 'soon', 'warn'),
					item('e', 'off', 'calm')
				]
			}).maintenance
		);
		expect(due.map(({ name }) => name).join('')).toBe('bcd');
		expect(rest.map(({ name }) => name).join('')).toBe('ae');
	});
	it('puts the snoozed ones last, by ID or name', () => {
		const items = read({
			maintenance: [
				{ id: '7', name: 'a', state: 'overdue', tone: 'bad' },
				{ name: 'b', state: 'soon', tone: 'warn' },
				{ id: '9', name: 'c', state: 'soon', tone: 'warn' }
			]
		}).maintenance;
		const { awake, asleep } = splitSnoozed(items, { '7': now, b: now, gone: now });
		expect(awake.map(({ name }) => name)).toEqual(['c']);
		expect(asleep.map(({ name }) => name)).toEqual(['a', 'b']);
	});
	it('says until when, over midnight too', () => {
		const until = new Date(2026, 2, 11, 8, 41).getTime();
		expect(snoozeText(until, now)).toBe('Snoozed until tomorrow 08:41');
		expect(snoozeText(until, new Date(2026, 2, 11, 0, 1).getTime())).toBe('Snoozed until 08:41');
		// The end of a month, and the night the clocks change.
		expect(
			snoozeText(new Date(2026, 3, 1, 9).getTime(), new Date(2026, 2, 31, 23, 59).getTime())
		).toBe('Snoozed until tomorrow 09:00');
		expect(
			snoozeText(new Date(2026, 2, 29, 23, 30).getTime(), new Date(2026, 2, 28, 23, 30).getTime())
		).toBe('Snoozed until tomorrow 23:30');
	});
	it('says days or km, whichever is nearer', () => {
		expect(left({ on: '2026-03-20', days_left: 10, km_left: 5440 })).toBe('10 days left');
		expect(left({ on: '2026-03-20', on_estimated: true, days_left: 10, km_left: 544 })).toBe(
			'544 km left'
		);
		expect(left({ days_left: 1 })).toBe('1 day left');
		expect(left({ days_left: 0 })).toBe('Due today');
		expect(left({ days_left: -1234, km_left: 40 })).toBe('1\u2009234 days overdue');
		expect(left({ km_left: -1200 })).toBe('1\u2009200 km overdue');
		expect(left({ days_left: 90, km_left: -5 })).toBe('5 km overdue');
		expect(left({ km_left: 0 })).toBe('Due now');
	});
	it('says about when it’s an estimate', () => {
		const guessed = { odometer: { km: 1, estimated: true, read_on: '2026-03-01' } };
		expect(left({ on_estimated: true, days_left: 9, km_left: 500 }, guessed)).toBe(
			'About 500 km left'
		);
		expect(left({ on_estimated: true, days_left: 9 })).toBe('About 9 days left');
		expect(left({ days_left: 9 }, guessed)).toBe('9 days left');
	});
	it('goes on counting days while the copy gets older', () => {
		expect(left({ days_left: 3 }, {}, now + 2 * 24 * hour)).toBe('1 day left');
		expect(left({ days_left: 3 }, {}, now + 5 * 24 * hour)).toBe('2 days overdue');
		expect(left({ days_left: 3 }, {}, 0)).toBe('3 days left');
		expect(left({ days_left: 3 }, { generated_at: 'soon' })).toBe('3 days left');
	});
	it('has words without a date', () => {
		const car = read({
			maintenance: ['no_record', 'off', 'ok', 'overdue'].map((state) => ({
				name: 'x',
				state,
				tone: 'calm'
			}))
		});
		expect(car.maintenance.map((item) => itemText(item, car, now))).toEqual([
			'No record',
			'Not tracked',
			'Fine',
			'Overdue'
		]);
	});
	it('notes the last time and the likely cost', () => {
		const note = (more: object) =>
			itemNote(
				read({ maintenance: [{ name: 'x', currency: 'SEK', ...more }] }).maintenance[0]
			).join(' ');
		expect(
			note({
				action: 'replace',
				last: { on: '2025-03-20', km: 109000, km_estimated: true },
				cost_estimate: 1500
			})
		).toBe('Replace. Last 2025-03-20, about 109\u2009000 km. About 1\u2009500 kr.');
		expect(note({ cost_estimate: 0 })).toBe('Free.');
		expect(note({})).toBe('');
	});
});

describe('words and numbers', () => {
	it('formats money', () => {
		expect(money(12345.6, 'SEK')).toBe('12\u2009346 kr');
		expect(money(18.4, 'EUR')).toBe('18.40 EUR');
		expect(money(1.5, 'SEK', 2)).toBe('1.50 kr');
		expect(costText(0, 'SEK')).toBe('Free');
	});
	it('names categories and km', () => {
		expect(categoryName('service/oil change')).toBe('Oil change');
		expect(categoryName('fuel')).toBe('Fuel');
		expect(kmText({ km: 1234, kmEstimated: true })).toBe('about 1\u2009234 km');
		expect(kmText({ kmEstimated: true })).toBeUndefined();
	});
	it('shows a link’s label and keeps the line breaks', () => {
		expect(commentText('See [the bill](https://example.com/a_(1)?x=1), then\r\ncall')).toBe(
			'See the bill, then\ncall'
		);
		expect(commentText('![photo](a.png) and [a [b] c](x) [](y)')).toBe('photo and a [b] c link');
		expect(commentText('[x\\]](u) [not a link] (really) <https://example.com>')).toBe(
			'x] [not a link] (really) https://example.com'
		);
		expect(commentText('<b>bold</b>')).toBe('<b>bold</b>');
		const start = performance.now();
		commentText('['.repeat(20_000) + '](' + '('.repeat(5_000));
		expect(performance.now() - start).toBeLessThan(2_000);
	});
	it('knows a long comment', () => {
		expect(isLong('short')).toBe(false);
		expect(isLong('a\nb\nc\nd')).toBe(true);
		expect(isLong('x'.repeat(200))).toBe(true);
	});
});

describe('the age of the copy', () => {
	it('shows after a day, or sooner when the last try failed', () => {
		const age = (hours: number, problem?: string) =>
			copyAge({ fetchedAt: now - hours * hour, problem }, now);
		expect(age(23)).toBeUndefined();
		expect(age(25)).toBe('Copied from the CRM 25 h ago');
		expect(age(3, 'Offline')).toBe('Copied from the CRM 3 h ago');
		expect(age(0.5, 'Offline')).toBeUndefined();
		expect(copyAge({ problem: 'Offline' }, now)).toBeUndefined();
		expect(copyAge(null, now)).toBeUndefined();
	});
});
