/** Dev only: made-up batteries. The whole of it is invented, also what goes wrong. `history-<name>` picks what the phone has. */
import type { BatteryHistory } from '../bridge';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** The same every time, from -0.5 to 0.5. */
const noise = (seed: number) => {
	const value = Math.sin(seed * 127.1) * 43758.5453;
	return value - Math.floor(value) - 0.5;
};
/** Millivolts from the others at rest. Block 6 is a bit emptier. */
const own = [4, -2, 1, 3, -3, -14, 5, 6];
/** Milliohms more than the others. Block 3 gets worse over the year. */
const more = (block: number, year: number) =>
	block === 2 ? 0.2 + 1.1 * year : 0.05 * noise(block);

interface Shape {
	drives: number;
	faults?: boolean;
	/** The car says the same resistance forever. */
	constant?: boolean;
	/** From before the app asked for any of it. */
	bare?: boolean;
	problem?: string;
}
const shapes: Record<string, Shape> = {
	year: { drives: 430 },
	faults: { drives: 160, faults: true },
	month: { drives: 34 },
	constant: { drives: 34, constant: true },
	one: { drives: 1 },
	/** The phone has only two drives of its own. */
	offline: { drives: 2, problem: 'Can’t reach the NAS right now.' },
	old: {
		drives: 2,
		constant: true,
		problem: 'The NAS doesn’t offer the history yet. It needs an update.'
	},
	bare: { drives: 12, bare: true },
	none: { drives: 0 }
};

const sums = () => ({
	n: 0,
	v: Array<number>(8).fill(0),
	off: Array<number>(8).fill(0),
	low: Array<number>(8).fill(0)
});

/** One answer a minute. */
function blocksOf(from: number, minutes: number, i: number, year: number, isDetailed: boolean) {
	const all = { all: sums(), rest: sums(), work: sums(), charge: sums() };
	const spread = [0, 0];
	const answers = Array.from({ length: minutes }, (_, at) => {
		const kinds = ['rest', 'work', 'charge', 'work'] as const;
		const kind = kinds[Math.floor(Math.abs(noise(i * 91 + at)) * 8) % 4];
		const amps = { rest: 2, work: 45, charge: -38 }[kind] + noise(at + i) * 6;
		const percent = 52 + 6 * Math.sin(at / 9 + i);
		const mv = own.map((off, block) => {
			const sag = amps * (16 + more(block, year));
			return Math.round(
				25_600 + (percent - 50) * 57 + off - sag + noise(i * 7 + at * 13 + block) * 5
			);
		});
		const sorted = mv.toSorted((a, b) => a - b);
		const middle = Math.floor((sorted[3] + sorted[4]) / 2);
		for (const sum of [all.all, all[kind]]) {
			sum.n++;
			mv.forEach((it, block) => {
				sum.v[block] += it;
				sum.off[block] += it - middle;
				if (it === sorted[0]) sum.low[block]++;
			});
		}
		spread[0] += sorted[7] - sorted[0];
		spread[1] = Math.max(spread[1], sorted[7] - sorted[0]);
		return [from + at * minute, Math.round(amps * 10), Math.round(percent), ...mv];
	});
	return { ...all, spread, last: answers.at(-1), ...(isDetailed && { answers }) };
}

export function simHistory(scene: string, now: number): BatteryHistory {
	const shape = shapes[scene.replace(/^history-/, '')] ?? shapes.month;
	const last = now - 35 * minute;
	const starts = Array.from({ length: shape.drives }, (_, i) => {
		const earlier = [0, 9 * hour, 4 * hour][i % 3];
		return last - Math.floor(i / 1.4) * day - earlier - Math.abs(noise(i)) * hour;
	}).sort((a, b) => a - b);
	const first = starts[0] ?? last;
	const span = Math.max(day, last - first);
	let km = 900;
	const drives = starts.map((from, i) => {
		// The newest one ended a moment ago.
		const minutes = Math.round(i === starts.length - 1 ? 26 : 9 + Math.abs(noise(i * 3)) * 60);
		const to = from + minutes * minute;
		const drive = { id: `past-${i}`, from, to };
		if (shape.bare) return drive;
		const year = (from - first) / span;
		const summer = Math.cos(((from - Date.UTC(2026, 6, 20)) / (365 * day)) * 2 * Math.PI);
		const outside = 8 + 12 * summer + noise(i * 17) * 5;
		const isDetailed = i >= starts.length - 40;
		const points = Array.from({ length: minutes }, (_, at) => [
			from + at * minute,
			Math.round(14_350 + (10 - outside) * 14 + 120 * Math.exp(-at / 8) + noise(i + at) * 30)
		]);
		const volts = points.map(([, mv]) => mv);
		const codes = !shape.faults
			? ''
			: i >= 60 && i < 84
				? 'P0A93'
				: i >= 118 && i < 122
					? 'P0A93,P0420'
					: '';
		if (shape.faults && i === 84) km = 0;
		const before = km;
		km += Math.round(minutes * 0.7);
		return {
			...drive,
			blocks: blocksOf(from, minutes, i, year, isDetailed),
			ohm: [
				to,
				...own.map((_, block) =>
					shape.constant ? 12 : Math.round(16 + (20 - outside) * 0.18 + more(block, year) * 3)
				)
			],
			v12: {
				n: minutes,
				sum: volts.reduce((sum, mv) => sum + mv, 0),
				min: Math.min(...volts),
				max: Math.max(...volts),
				...(isDetailed && { points })
			},
			hybridC: [Math.round((outside + 9) * 10), 1],
			batteryC: [Math.round((outside + 3) * 10), 1],
			outsideC: [Math.round(outside * 10), 1],
			codes: [{ from: from + minute, to, codes }],
			cleared: { first: [from, before], last: [to, km] }
		};
	});
	/** The adapter reads 0.2 V too much, and says so whenever the car was on. */
	const adapter = starts.flatMap((from, i) => {
		if (shape.bare) return [];
		const tenths = (volts: number) => Math.round(volts * 10) * 100;
		const rested = 12.85 - (i > starts.length * 0.7 ? 0.2 : 0) + noise(i * 5) * 0.2;
		return [
			...(i % 5 === 2 ? [[from - 5 * minute, tenths(rested), 9 * hour, null]] : []),
			...(i % 5 === 3 ? [[from, 14_700, 0, 14_500]] : []),
			...(i % 6 === 1 ? [[from + 75 * minute, tenths(13.2), 6 * minute, null]] : [])
		].filter(([at]) => at! < now);
	});
	return {
		...(shape.problem ? { problem: shape.problem } : { fetchedAt: now - 2 * minute }),
		drives,
		adapter
	};
}
