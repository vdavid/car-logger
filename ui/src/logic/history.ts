/** What the phone sends about the batteries and the fault codes, checked. The contract is in docs/architecture.md, "History". */
import type { BatteryHistory } from '../bridge';

export const blockCount = 8;
export const cellsPerBlock = 7;

/** What the battery did, by the current: within 5 A, from 15 A out, from 15 A in. */
export type Doing = 'rest' | 'work' | 'charge';
export type Tally = [sum: number, n: number];
export interface Sums {
	n: number;
	/** Millivolts, for each block: its own, and its distance from each answer's median. */
	v: number[];
	off: number[];
	/** How often it was the lowest. */
	low: number[];
}
/** One answer: all blocks at the same moment. */
export interface Answer {
	at: number;
	amps?: number;
	percent?: number;
	mv: number[];
}
export type Point = [at: number, mv: number];
export interface Drive {
	id: string;
	from: number;
	to: number;
	blocks?: Partial<Record<Doing, Sums>> & {
		all: Sums;
		spread: [sum: number, max: number];
		last: Answer;
		/** One a minute, and missing for older drives. */
		answers: Answer[];
	};
	ohm?: { at: number; mohm: number[] };
	v12?: { n: number; sum: number; min: number; max: number; off: Point[]; points: Point[] };
	/** Tenths of a degree. */
	hybridC?: Tally;
	batteryC?: Tally;
	outsideC?: Tally;
	codes: { from: number; to: number; codes: string }[];
	cleared?: { first: Point; last: Point; drops: [before: number, after: number, km: number][] };
}
export interface AdapterReading {
	at: number;
	mv: number;
	/** How long ago the car last answered. 0 while it was on. */
	sinceCar?: number;
	/** What the car said about the same voltage at the same time. */
	carMv?: number;
}
export interface History {
	fetchedAt?: number;
	problem?: string;
	/** Oldest first. */
	drives: Drive[];
	adapter: AdapterReading[];
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown) =>
	typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
/** Exactly so many numbers, or nothing. */
const nums = (value: unknown, count: number): number[] | undefined => {
	const all = list(value);
	return all.length === count && all.every((it) => num(it) !== undefined)
		? (all as number[])
		: undefined;
};
const points = (value: unknown) =>
	list(value).flatMap((it) => {
		const point = nums(it, 2);
		return point ? [point as Point] : [];
	});

function sums(value: unknown): Sums | undefined {
	if (!isObject(value)) return undefined;
	const n = num(value.n);
	const [v, off, low] = ['v', 'off', 'low'].map((name) => nums(value[name], blockCount));
	return n && v && off && low ? { n, v, off, low } : undefined;
}
function answer(value: unknown): Answer | undefined {
	const row = list(value);
	const at = num(row[0]);
	const mv = nums(row.slice(3), blockCount);
	if (at === undefined || !mv) return undefined;
	const amps = num(row[1]);
	return { at, amps: amps === undefined ? undefined : amps / 10, percent: num(row[2]), mv };
}
function blocks(value: unknown): Drive['blocks'] {
	if (!isObject(value)) return undefined;
	const all = sums(value.all);
	const spread = nums(value.spread, 2);
	const last = answer(value.last);
	if (!all || !spread || !last) return undefined;
	return {
		all,
		rest: sums(value.rest),
		work: sums(value.work),
		charge: sums(value.charge),
		spread: spread as [number, number],
		last,
		answers: list(value.answers)
			.map(answer)
			.filter((it) => it !== undefined)
	};
}
function volts(value: unknown): Drive['v12'] {
	if (!isObject(value)) return undefined;
	const [n, sum, min, max] = [value.n, value.sum, value.min, value.max].map(num);
	if (!n || sum === undefined || min === undefined || max === undefined) return undefined;
	return { n, sum, min, max, off: points(value.off), points: points(value.points) };
}
function cleared(value: unknown): Drive['cleared'] {
	if (!isObject(value)) return undefined;
	const [first, last] = [nums(value.first, 2), nums(value.last, 2)];
	if (!first || !last) return undefined;
	const drops = list(value.drops).flatMap((it) => {
		const drop = nums(it, 3);
		return drop ? [drop as [number, number, number]] : [];
	});
	return { first: first as Point, last: last as Point, drops };
}

/** Takes what it knows and leaves out the rest, so one odd drive can't break a page. */
export function readHistory(sent: BatteryHistory): History {
	const drives = list(sent.drives).flatMap((it): Drive[] => {
		if (!isObject(it) || typeof it.id !== 'string') return [];
		const [from, to] = [num(it.from), num(it.to)];
		if (from === undefined || to === undefined) return [];
		const ohm = nums(it.ohm, blockCount + 1);
		return [
			{
				id: it.id,
				from,
				to,
				blocks: blocks(it.blocks),
				ohm: ohm && { at: ohm[0], mohm: ohm.slice(1) },
				v12: volts(it.v12),
				hybridC: nums(it.hybridC, 2) as Tally | undefined,
				batteryC: nums(it.batteryC, 2) as Tally | undefined,
				outsideC: nums(it.outsideC, 2) as Tally | undefined,
				codes: list(it.codes).flatMap((run) => {
					if (!isObject(run) || typeof run.codes !== 'string') return [];
					const [first, last] = [num(run.from), num(run.to)];
					return first === undefined || last === undefined
						? []
						: [{ from: first, to: last, codes: run.codes }];
				}),
				cleared: cleared(it.cleared)
			}
		];
	});
	const adapter = list(sent.adapter).flatMap((it): AdapterReading[] => {
		const [at, mv, sinceCar, carMv] = list(it).map(num);
		return at === undefined || mv === undefined ? [] : [{ at, mv, sinceCar, carMv }];
	});
	return {
		fetchedAt: num(sent.fetchedAt),
		problem: typeof sent.problem === 'string' ? sent.problem : undefined,
		drives: drives.sort((a, b) => a.from - b.from),
		adapter: adapter.sort((a, b) => a.at - b.at)
	};
}

export const degrees = (tally: Tally | undefined) =>
	tally && tally[1] > 0 ? tally[0] / tally[1] / 10 : undefined;

const day = 24 * 3_600_000;
export type Span = 'drive' | 'month' | 'all';
/** The last 30 days, or everything. */
export const within = (drives: Drive[], span: Span, now: number) =>
	span === 'all' ? drives : drives.filter(({ to }) => now - to <= 30 * day);

export const median = (values: number[]): number | undefined => {
	if (!values.length) return undefined;
	const sorted = values.toSorted((a, b) => a - b);
	const half = sorted.length >> 1;
	return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
