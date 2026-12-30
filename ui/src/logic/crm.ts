/**
 * The CRM's copy: what's due, the service log, the fuelings, and the costs. The contract is in docs/architecture.md, "The CRM's
 * copy". The CRM decides what matters. This only picks the words, and nothing here is a live value.
 */

import type { Crm } from '../bridge';
import { ago, number } from './format';
import { clockTime, isoDay } from './trips';

type Fields = Record<string, unknown>;
export type Tone = 'bad' | 'warn' | 'calm';
interface Km {
	km?: number;
	kmEstimated: boolean;
}
export interface Item {
	/** The CRM's, or the name if it has none. The phone does the same. */
	id: string;
	name: string;
	action?: string;
	state: string;
	tone: Tone;
	last?: Km & { on: string };
	next?: { on?: string; onEstimated: boolean; daysLeft?: number; kmLeft?: number };
	costEstimate?: number;
	currency: string;
	whereDone?: string;
	/** The owner's own notes on how to do it, in Markdown: `noteText.ts` reads them. */
	howTo?: string;
}
export interface ServiceEntry extends Km {
	on: string;
	category: string;
	comment?: string;
	cost?: number;
	currency: string;
	/** What was measured, by the CRM's own keys. */
	readings: { key: string; value: number }[];
}
export interface Fueling extends Km {
	on: string;
	liters: number;
	pricePerLiter?: number;
	total?: number;
	currency: string;
	consumption?: number;
}
export interface Cost {
	currency: string;
	total: number;
	fuel?: number;
}
export interface Year {
	year: string;
	km?: number;
	consumption?: number;
	costs: Cost[];
}
export interface CrmCar {
	/** The day the CRM counted from. */
	day: string;
	/** The odometer it counted with is a guess, so the km left are too. */
	kmEstimated: boolean;
	maintenance: Item[];
	service: ServiceEntry[];
	fuelings: Fueling[];
	consumption?: number;
	perKm: Cost[];
	categories: { category: string; amount: number; currency: string }[];
	years: Year[];
}

const isObject = (value: unknown): value is Fields =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const fields = (value: unknown): Fields => (isObject(value) ? value : {});
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);
const num = (value: unknown) =>
	typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const day = (value: unknown) => text(value)?.match(/^\d{4}-\d\d-\d\d/)?.[0];
const kmOf = (from: Fields): Km => ({ km: num(from.km), kmEstimated: from.km_estimated === true });
const currencyOf = (from: Fields) => text(from.currency) ?? '';
const costOf = (from: Fields): Cost[] => {
	const total = num(from.total);
	return total === undefined ? [] : [{ currency: currencyOf(from), total, fuel: num(from.fuel) }];
};

/** Takes what it knows and leaves out the rest, so one odd entry can't break a screen. */
export function crmCar(answer: unknown): CrmCar | undefined {
	if (!isObject(answer)) return undefined;
	const summary = fields(answer.summary);
	return {
		day: day(answer.generated_at) ?? '',
		kmEstimated: fields(answer.odometer).estimated === true,
		maintenance: list(answer.maintenance).flatMap((item) => {
			const name = text(item.name);
			const last = fields(item.last);
			const next = fields(item.next);
			const lastOn = day(last.on);
			if (!name) return [];
			return {
				id: text(item.id) ?? name,
				name,
				action: text(item.action),
				state: text(item.state) ?? '',
				tone: item.tone === 'bad' || item.tone === 'warn' ? item.tone : 'calm',
				last: lastOn ? { on: lastOn, ...kmOf(last) } : undefined,
				next: {
					on: day(next.on),
					onEstimated: next.on_estimated === true,
					daysLeft: num(next.days_left),
					kmLeft: num(next.km_left)
				},
				costEstimate: num(item.cost_estimate),
				currency: currencyOf(item),
				whereDone: text(item.where_done)?.trim(),
				howTo: text(item.how_to)?.trim()
			};
		}),
		service: list(answer.service).flatMap((entry) => {
			const on = day(entry.on);
			const category = text(entry.category);
			if (!on || !category) return [];
			return {
				on,
				category,
				comment: text(entry.comment),
				cost: num(entry.cost),
				currency: currencyOf(entry),
				readings: list(entry.readings).flatMap((reading) => {
					const [key, value] = [text(reading.key), num(reading.value)];
					return key && value !== undefined ? [{ key, value }] : [];
				}),
				...kmOf(entry)
			};
		}),
		fuelings: list(answer.fuelings).flatMap((entry) => {
			const on = day(entry.on);
			const liters = num(entry.liters);
			if (!on || liters === undefined) return [];
			return {
				on,
				liters,
				pricePerLiter: num(entry.price_per_liter),
				total: num(entry.total),
				currency: currencyOf(entry),
				consumption: num(entry.consumption),
				...kmOf(entry)
			};
		}),
		consumption: num(summary.consumption),
		perKm: list(summary.per_km).flatMap(costOf),
		categories: list(summary.categories).flatMap((entry) => {
			const category = text(entry.category);
			const amount = num(entry.amount);
			if (!category || amount === undefined) return [];
			return { category, amount, currency: currencyOf(entry) };
		}),
		years: list(summary.years).flatMap((entry) => {
			const year = text(entry.year);
			if (!year) return [];
			return {
				year,
				km: num(entry.km),
				consumption: num(entry.consumption),
				costs: list(entry.costs).flatMap(costOf)
			};
		})
	};
}

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const about = (estimated: boolean, words: string) => (estimated ? `about ${words}` : words);

/** 1 234 kr, 18.40 kr, but 18.40 EUR. The small change of a big sum says nothing. */
export function money(amount: number, currency: string, decimals?: number): string {
	const digits = decimals ?? (Math.abs(amount) >= 100 || Number.isInteger(amount) ? 0 : 2);
	return `${number(amount, digits)} ${currency === 'SEK' ? 'kr' : currency}`.trimEnd();
}
export const costText = (amount: number, currency: string) =>
	amount === 0 ? 'Free' : money(amount, currency);

export const kmText = ({ km, kmEstimated }: Km) =>
	km === undefined ? undefined : about(kmEstimated, `${number(km)} km`);

/** `service/oil change` is an oil change. */
export const categoryName = (category: string) =>
	capital(category.slice(category.lastIndexOf('/') + 1).trim() || category);

/** What needs something: by the CRM's state, or its tone if there's ever a state this app doesn't know. The order stays. */
export function sortItems(items: Item[]): { due: Item[]; rest: Item[] } {
	const isDue = ({ state, tone }: Item) =>
		state === 'overdue' || state === 'soon' || tone !== 'calm';
	return { due: items.filter(isDue), rest: items.filter((item) => !isDue(item)) };
}

/** The snoozed ones go below the others that are due. Whatever isn't due any more has no use for a snooze. */
export function splitSnoozed(due: Item[], snoozed: Record<string, number>) {
	const isSnoozed = ({ id }: Item) => Object.hasOwn(snoozed, id);
	return { awake: due.filter((item) => !isSnoozed(item)), asleep: due.filter(isSnoozed) };
}

/** “Snoozed until tomorrow 08:41”, and only the time once it's that day. */
export function snoozeText(until: number, now: number): string {
	const tomorrow = new Date(now);
	tomorrow.setDate(tomorrow.getDate() + 1);
	const then = isoDay(new Date(until));
	// A flight east can put it two days ahead.
	const day =
		then === isoDay(new Date(now)) ? '' : then === isoDay(tomorrow) ? 'tomorrow ' : `${then} `;
	return `Snoozed until ${day}${clockTime(until)}`;
}

const dayMs = 24 * 60 * 60_000;
/** Days that passed since the CRM counted. */
function daysSince(day: string, now: number): number {
	const today = new Date(now);
	const from = Date.parse(`${day}T00:00:00Z`);
	const to = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
	return Number.isNaN(from) ? 0 : Math.max(0, Math.round((to - from) / dayMs));
}

/**
 * What's left, in whichever runs out first: a day that comes from the odometer means that the km do. Days go on counting while
 * the copy gets older. Km can't, so they're only as good as the odometer the CRM had.
 */
export function leftText(item: Item, car: CrmCar, now: number): string | undefined {
	const { daysLeft, kmLeft, onEstimated = false } = item.next ?? {};
	const days = daysLeft === undefined ? undefined : daysLeft - daysSince(car.day, now);
	if (kmLeft !== undefined && (days === undefined || onEstimated || (kmLeft <= 0 && days > 0))) {
		if (kmLeft === 0) return 'Due now';
		const words = `${number(Math.abs(kmLeft))} km ${kmLeft < 0 ? 'overdue' : 'left'}`;
		return capital(about(car.kmEstimated, words));
	}
	if (days === undefined) return undefined;
	if (days === 0) return onEstimated ? 'About now' : 'Due today';
	const count = `${number(Math.abs(days))} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
	return capital(about(onEstimated, `${count} ${days < 0 ? 'overdue' : 'left'}`));
}

const states: Record<string, string> = { no_record: 'No record', off: 'Not tracked' };
/** The right side of an item: what's left, or why there's nothing to say about that. */
export const itemText = (item: Item, car: CrmCar, now: number) =>
	states[item.state] ??
	leftText(item, car, now) ??
	(item.state === 'overdue' ? 'Overdue' : item.state === 'soon' ? 'Soon' : 'Fine');

/** “Replace.”, “Last 2025-03-20, 109 000 km.”, “About 500 kr.” In parts, since a line may only break between them. */
export function itemNote({ action, last, costEstimate, currency }: Item): string[] {
	const parts = [
		action && capital(action),
		last && `Last ${[last.on, kmText(last)].filter(Boolean).join(', ')}`,
		costEstimate !== undefined &&
			(costEstimate === 0 ? 'Free' : `About ${money(Math.round(costEstimate), currency)}`)
	].filter(Boolean);
	return parts.map((part) => `${part}.`);
}
export const itemName = ({ name }: Item) => capital(name);

const label = String.raw`((?:\\.|[^\[\]\\]|\[[^\[\]]*\])*)`;
const target = String.raw`\((?:[^()\n]|\([^()\n]*\))*\)`;
const link = new RegExp(String.raw`!?\[${label}\]${target}`, 'g');
/** A comment as plain text: a Markdown link is only its label. The line breaks stay. */
export function commentText(comment: string): string {
	return comment
		.replace(link, (_, words: string) => words.replace(/\\(.)/g, '$1').trim() || 'link')
		.replace(/<(https?:\/\/[^\s<>]+)>/g, '$1')
		.replace(/\r\n?/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
/** Longer than about three lines on the phone. */
export const isLong = (comment: string) => comment.length > 150 || comment.split('\n').length > 3;

const hour = 60 * 60_000;
/** Only when it matters: after a day, or sooner when the last try to get a new copy failed. */
export function copyAge(crm: Crm | null, now: number): string | undefined {
	if (crm?.fetchedAt === undefined) return undefined;
	const age = now - crm.fetchedAt;
	return age > (crm.problem ? hour : 24 * hour) ? `Copied from the CRM ${ago(age)}` : undefined;
}

export const consumptionText = (value: number) => `${number(value, 1)} l/100 km`;
export const costsText = (costs: { currency: string; total: number }[]) =>
	costs.map(({ total, currency }) => money(total, currency)).join(' and ');
export const hasFuel = (car: CrmCar | undefined) =>
	!!car &&
	(car.fuelings.length > 0 ||
		car.years.length > 0 ||
		car.categories.length > 0 ||
		car.perKm.length > 0);
