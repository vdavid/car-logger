/** Everything the car tells, grouped by where it lives, for the page behind Service. */

import type { CarState, SignalInfo, Tier } from '../bridge';
import { ageOf, ago, number } from './format';
import { lastKnown } from './reading';

/** In the order of the page. The native side picks one per signal; any other word lands at the end. */
export const groups = [
	'Engine',
	'Hybrid system',
	'Battery',
	'Brakes and steering',
	'Climate',
	'Camera and radar',
	'Body and lights',
	'Dashboard',
	'Tires',
	'Other'
];

export interface ReadingRow {
	key: string;
	name: string;
	value: string;
	/** Missing for a live one. */
	age?: string;
	request: string;
	/** How often it's asked for. */
	pace: string;
	/** When the value was last seen to change. */
	changed: string;
}
export interface ReadingGroup {
	name: string;
	rows: ReadingRow[];
	/** Answers nobody understands yet, as hex. */
	raw: { key: string; name: string; text: string }[];
}

const paces: Record<Tier, string> = {
	fast: 'At most once a second',
	quick: 'At most every two seconds',
	medium: 'At most every 10 seconds',
	slow: 'At most once a minute',
	once: 'At most every five minutes'
};

function valueOf(num: number | undefined, text: string | undefined, unit?: string): string {
	if (num === undefined) return text ? text[0].toUpperCase() + text.slice(1) : 'None';
	const decimals = (String(Math.round(num * 100) / 100).split('.')[1] ?? '').length;
	return number(num, decimals) + (unit ? (unit === '%' ? '%' : `\u00a0${unit}`) : '');
}

/** What the car hasn't told isn't there. `query` looks in names and keys. */
export function readingsOf(
	info: Record<string, SignalInfo>,
	car: CarState | null,
	now: number,
	query = ''
): ReadingGroup[] {
	const wanted = query.trim().toLowerCase();
	const found = new Map(groups.map((name) => [name, { name, rows: [], raw: [] } as ReadingGroup]));
	for (const [key, about] of Object.entries(info)) {
		const signal = car?.signals[key];
		const reading = lastKnown(car, key, now);
		if (!signal || reading.kind === 'missing') continue;
		if (wanted && !`${about.name}\n${key}`.toLowerCase().includes(wanted)) continue;
		const group = found.get(about.group) ?? found.get('Other')!;
		if (about.raw) {
			const name = about.name.replace(/, undecoded$/, '');
			group.raw.push({ key, name, text: reading.text ?? '' });
			continue;
		}
		group.rows.push({
			key,
			name: about.name,
			value: valueOf(reading.num, reading.text, about.unit),
			age: ageOf(reading),
			request: about.request,
			pace: paces[signal.tier],
			changed:
				signal.changed === undefined
					? 'Not seen yet'
					: capital(ago(Math.max(0, now - signal.changed)))
		});
	}
	return [...found.values()].filter(({ rows, raw }) => rows.length || raw.length);
}

/** Two columns of about the same length, in order. Unfolding a row doesn't count, or groups would jump across. */
export function columnsOf(found: ReadingGroup[]): [ReadingGroup[], ReadingGroup[]] {
	const length = ({ rows, raw }: ReadingGroup) => 2 + rows.length + (raw.length ? 1 : 0);
	const half = found.reduce((sum, group) => sum + length(group), 0) / 2;
	let before = 0;
	const cut = found.findIndex((group) => {
		const middle = before + length(group) / 2;
		before += length(group);
		return middle > half;
	});
	return cut < 1 ? [found, []] : [found.slice(0, cut), found.slice(cut)];
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export const rawLine = (count: number, more: boolean) =>
	`${count} ${more ? 'more ' : ''}${count === 1 ? 'answer is' : 'answers are'} stored, not understood yet`;
