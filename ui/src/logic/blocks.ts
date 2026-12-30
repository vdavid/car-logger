/** The hybrid battery's blocks, compared. Why it's like this: docs/specs/battery-history.md. */
import {
	blockCount,
	cellsPerBlock,
	degrees,
	median,
	type Doing,
	type Drive,
	type Sums
} from './history';
import { isoDay } from './trips';

/** Volts per block for each percent of charge, at rest and between 40 and 62%: from a published model of this kind of cell (docs/specs/battery-history.md). */
const voltsPerPercent = 0.057;
/** How many percent of charge so many volts between two resting blocks are. */
export const chargeApart = (volts: number) => volts / voltsPerPercent;

export interface BlockRow {
	/** From 1. */
	block: number;
	volts: number;
	perCell: number;
	/** Millivolts from the middle of the eight. */
	off: number;
	mohm?: number;
}
export function rowsOf(mv: number[], mohm?: number[]): BlockRow[] {
	const middle = median(mv) ?? 0;
	return mv.map((it, i) => ({
		block: i + 1,
		volts: it / 1000,
		perCell: it / 1000 / cellsPerBlock,
		off: it - middle,
		mohm: mohm?.[i]
	}));
}

const plus = (a: number[], b: number[]) => a.map((it, i) => it + b[i]);
const add = (a: Sums, b: Sums): Sums => ({
	n: a.n + b.n,
	v: plus(a.v, b.v),
	off: plus(a.off, b.off),
	low: plus(a.low, b.low)
});
/** Everything that these drives had in one state. */
export const sumOf = (drives: Drive[], doing: Doing): Sums | undefined =>
	drives
		.map(({ blocks }) => blocks?.[doing])
		.filter((it) => it !== undefined)
		.reduce<Sums | undefined>((all, it) => (all ? add(all, it) : it), undefined);

export interface Compared {
	n: number;
	/** Millivolts from the middle, on average. */
	off: number[];
	/** Percent of the answers in which it was the lowest. */
	low: number[];
}
export const compare = (sums: Sums | undefined): Compared | undefined =>
	sums && {
		n: sums.n,
		off: sums.off.map((it) => it / sums.n),
		low: sums.low.map((it) => (it / sums.n) * 100)
	};

/** How much further than the others a block moves, in millivolts: down under load, up while charging. Undefined without a rest to compare with. */
export function moves(drives: Drive[], block: number) {
	const [rest, work, charge] = (['rest', 'work', 'charge'] as const).map(
		(doing) => compare(sumOf(drives, doing))?.off[block - 1]
	);
	return {
		sag: rest === undefined || work === undefined ? undefined : work - rest,
		rise: rest === undefined || charge === undefined ? undefined : charge - rest
	};
}

export interface Bucket {
	/** In the middle of its drives. */
	at: number;
	from: number;
	to: number;
	drives: Drive[];
}
const day = 24 * 3_600_000;
/** One a day, one a week from four months on, and one a month from three years on, so a phone's width always has room for them. */
export function buckets(drives: Drive[]): Bucket[] {
	if (!drives.length) return [];
	const span = drives[drives.length - 1].to - drives[0].from;
	const key = ({ from }: Drive) =>
		span > 3 * 365 * day
			? isoDay(new Date(from)).slice(0, 7)
			: span > 120 * day
				? `${Math.floor(from / (7 * day))}`
				: isoDay(new Date(from));
	const groups = new Map<string, Drive[]>();
	for (const drive of drives) {
		const group = groups.get(key(drive));
		if (group) group.push(drive);
		else groups.set(key(drive), [drive]);
	}
	return [...groups.values()].map((all) => ({
		at: all.reduce((sum, { from, to }) => sum + (from + to) / 2, 0) / all.length,
		from: all[0].from,
		to: all[all.length - 1].to,
		drives: all
	}));
}

/** On average and at most, in volts. */
export function spreadOver(drives: Drive[]): { mean: number; max: number } | undefined {
	const known = drives.flatMap(({ blocks }) => (blocks ? [blocks] : []));
	const n = known.reduce((sum, { all }) => sum + all.n, 0);
	if (!n) return undefined;
	return {
		mean: known.reduce((sum, { spread }) => sum + spread[0], 0) / n / 1000,
		max: Math.max(...known.map(({ spread }) => spread[1])) / 1000
	};
}

/** Milliohms change with the temperature, so only drives with the battery about as warm as the last time compare. */
const similarC = 5;
export function resistances(drives: Drive[]) {
	const known = drives.flatMap(({ ohm, hybridC }) =>
		ohm ? [{ ...ohm, c: degrees(hybridC) }] : []
	);
	const c = known.findLast((it) => it.c !== undefined)?.c;
	return {
		c,
		points: known.filter(
			(it) => c !== undefined && it.c !== undefined && Math.abs(it.c - c) <= similarC
		),
		last: known.at(-1),
		/** The same number for all blocks on every one of a few drives: that's hardly measured. */
		constant: known.length >= 5 && new Set(known.flatMap(({ mohm }) => mohm)).size === 1
	};
}

export const allBlocks = Array.from({ length: blockCount }, (_, i) => i + 1);
