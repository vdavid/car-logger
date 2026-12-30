import { expect, it } from 'vitest';
import golden from '../../../catalog/history-golden.json';
import { simHistory } from '../sim/history';
import {
	buckets,
	chargeApart,
	compare,
	moves,
	resistances,
	rowsOf,
	spreadOver,
	sumOf
} from './blocks';
import { crmCar } from './crm';
import { clearings, daysAround, entriesAbout, episodes, onlyInLog } from './faultHistory';
import { degrees, median, readHistory, within } from './history';

const hour = 3_600_000;
const day = 24 * hour;
const start = Date.UTC(2026, 2, 3, 8);
const at = (i: number) => ({ id: `${i}`, from: start + i * day, to: start + i * day + hour });
const history = (drives: object[]) =>
	readHistory({ drives: drives.map((it, i) => ({ ...at(i), ...it })) }).drives;
const states = (off: number[], n = 10) => ({
	n,
	v: off.map((it) => (25_600 + it) * n),
	off: off.map((it) => it * n),
	low: off.map((it) => (it === Math.min(...off) ? n : 0))
});
/** Only block 3 differs. */
const third = (mv: number) => [0, 0, mv, 0, 0, 0, 0, 0];
const blocks = (rest: number, work: number, charge: number) => ({
	blocks: {
		all: states(third(rest), 30),
		rest: states(third(rest)),
		work: states(third(work)),
		charge: states(third(charge)),
		spread: [600, 40],
		last: [start, 21, 50, ...third(rest).map((it) => 25_600 + it)]
	}
});

it('reads what the server and the phone make', () => {
	const [drive] = readHistory({ drives: [golden.drive] }).drives;
	expect(drive.blocks!.all.n).toBe(golden.drive.blocks.all.n);
	expect(drive.blocks!.answers).toHaveLength(golden.drive.blocks.answers.length);
	expect(drive.blocks!.answers[0].amps).toBe(2);
	expect(drive.blocks!.last.amps).toBeUndefined();
	expect(drive.v12!.off).toHaveLength(1);
	expect(degrees(drive.batteryC)).toBe(6);
	expect(drive.ohm!.mohm).toHaveLength(8);
	expect(drive.codes).toHaveLength(4);
	expect(drive.cleared!.drops).toHaveLength(1);
});

it('leaves out what it can’t read, and keeps the rest', () => {
	const odd = {
		blocks: { all: { n: 1 } },
		v12: { n: 0 },
		codes: [3, { codes: 5 }],
		ohm: [1, 2]
	};
	const read = readHistory({
		drives: [
			null,
			{ id: 'no times' },
			{ id: 'later', from: 9, to: 10, ...odd },
			{ id: 'earlier', from: 5, to: 6, codes: 'odd' }
		],
		adapter: [[5, 12_600, null, null], ['x'], 3]
	});
	expect(read.drives.map(({ id }) => id)).toEqual(['earlier', 'later']);
	expect(read.drives[1]).toMatchObject({ blocks: undefined, v12: undefined, codes: [] });
	expect(read.drives[1].ohm).toBeUndefined();
	expect(read.adapter).toEqual([{ at: 5, mv: 12_600, sinceCar: undefined, carMv: undefined }]);
	expect(readHistory({}).drives).toEqual([]);
});

it('says how each block stands against the middle, and what that is per cell', () => {
	const mv = [25_600, 25_610, 25_620, 25_630, 25_640, 25_650, 25_660, 25_530];
	const rows = rowsOf(mv, [12, 12, 12, 12, 12, 12, 12, 15]);
	expect(rows[7]).toMatchObject({ block: 8, volts: 25.53, off: -95, mohm: 15 });
	expect(rows[0].perCell).toBeCloseTo(3.657, 3);
	expect(chargeApart(0.057)).toBeCloseTo(1);
	expect(median([3, 1, 2])).toBe(2);
	expect(median([])).toBeUndefined();
});

it('compares the blocks over several drives by what the battery did', () => {
	const drives = history([blocks(-4, -16, 6), blocks(-8, -20, 2), {}]);
	const rest = compare(sumOf(drives, 'rest'))!;
	expect([rest.n, rest.off[2], rest.low[2], rest.low[0]]).toEqual([20, -6, 100, 0]);
	expect(moves(drives, 3)).toEqual({ sag: -12, rise: 10 });
	expect(moves(drives, 1)).toEqual({ sag: 0, rise: 0 });
	expect(moves([], 1)).toEqual({ sag: undefined, rise: undefined });
	expect(spreadOver(drives)).toEqual({ mean: 0.02, max: 0.04 });
	expect(spreadOver([])).toBeUndefined();
});

it('makes a point per day, week, or month, by how much there is', () => {
	const every = (days: number, count: number) =>
		readHistory({
			drives: Array.from({ length: count }, (_, i) => ({
				id: `${i}`,
				from: start + i * days * day,
				to: start + i * days * day + hour
			}))
		}).drives;
	expect(buckets([])).toEqual([]);
	expect(buckets(every(0.1, 5))).toHaveLength(1);
	expect(buckets(every(1, 30))).toHaveLength(30);
	expect(buckets(every(1, 365)).length).toBeLessThanOrEqual(54);
	expect(buckets(every(5, 365)).length).toBeLessThanOrEqual(62);
	expect(within(every(1, 100), 'month', start + 99 * day)).toHaveLength(31);
});

it('compares resistance only at a similar temperature, and says when it’s no measurement', () => {
	const ohm = (mohm: number, c: number) => ({
		ohm: [start, ...Array(8).fill(mohm)],
		hybridC: [c * 10, 1]
	});
	const found = resistances(history([ohm(20, 5), ohm(14, 21), ohm(15, 24), ohm(14, 19)]));
	expect(found.points.map(({ mohm }) => mohm[0])).toEqual([14, 15, 14]);
	expect(found.constant).toBe(false);
	expect(resistances(history(Array(5).fill(ohm(12, 20)))).constant).toBe(true);
	expect(resistances(history(Array(4).fill(ohm(12, 20)))).constant).toBe(false);
	expect(resistances([]).last).toBeUndefined();
});

/** One drive a day, with what it was told. */
const checked = (...told: ([codes: string, km?: [first: number, last: number]] | null)[]) =>
	history(
		told.map((it, i) => {
			if (!it) return {};
			const [codes, km] = it;
			const { from, to } = at(i);
			return {
				codes: [{ from, to, codes }],
				...(km && { cleared: { first: [from, km[0]], last: [to, km[1]] } })
			};
		})
	);

it('knows since when a code was there, until when, and how it went', () => {
	const drives = checked(
		['', [100, 110]],
		['P0A80', [110, 120]],
		['P0A80,P0420', [120, 130]],
		['P0420', [130, 140]],
		['', [0, 5]]
	);
	const found = episodes(drives);
	expect(found.map(({ code }) => code)).toEqual(['P0420', 'P0A80']);
	expect(found[1]).toMatchObject({
		first: at(1).from,
		last: at(2).to,
		before: at(0).to,
		gone: at(3).from,
		cleared: false
	});
	expect(found[0]).toMatchObject({ cleared: true, gone: at(4).from });
	expect(clearings(drives)).toEqual([{ after: at(3).to, by: at(4).from }]);
});

it('claims nothing about a code that was there from the first check, is still there, or came back', () => {
	const found = episodes(checked(['P0A80'], [''], ['P0A80']));
	expect(found).toHaveLength(2);
	expect([found[0].before, found[0].gone]).toEqual([at(1).to, undefined]);
	expect([found[1].before, found[1].cleared]).toEqual([undefined, undefined]);
	expect(episodes([])).toEqual([]);
	// A drive on which nobody said anything changes nothing.
	expect(episodes(checked(['P0A80'], null, ['P0A80']))).toHaveLength(1);
});

it('finds a code in the service log only by its own name', () => {
	const fixing = (on: string, more: object) => ({ on, category: 'service/fixing', ...more });
	const car = crmCar({
		service: [
			fixing('2026-01-05', { comment: 'code p0a80, fixed', km: 1000 }),
			fixing('2026-02-05', { comment: 'part XP0A801 and the hybrid battery', km: 2000 }),
			fixing('2026-03-05', { km: 2500, km_estimated: true })
		],
		fuelings: [{ on: '2026-01-20', liters: 30, km: 1500 }]
	});
	expect(entriesAbout('P0A80', car).map(({ on }) => on)).toEqual(['2026-01-05']);
	expect(onlyInLog(car, []).map(({ fault }) => fault.code)).toEqual(['P0A80']);
	expect(onlyInLog(car, episodes(checked(['P0A80'])))).toEqual([]);
	expect(daysAround(1600, car)).toEqual({ after: '2026-01-20', before: '2026-02-05' });
	expect(daysAround(2400, car)).toEqual({ after: '2026-02-05', before: undefined });
	expect(
		daysAround(
			900,
			crmCar({ service: [fixing('2026-01-05', { km: 1000 }), fixing('2026-02-05', { km: 800 })] })
		)
	).toEqual({});
	expect(daysAround(5, undefined)).toEqual({ after: undefined, before: undefined });
});

it('can read the made-up histories too', () => {
	const drivesOf = (name: string) => readHistory(simHistory(`history-${name}`, start)).drives;
	for (const name of ['year', 'faults', 'one'])
		expect(drivesOf(name).every(({ blocks, v12 }) => blocks && v12)).toBe(true);
	expect(drivesOf('none')).toEqual([]);
	expect(drivesOf('bare').some(({ blocks }) => blocks)).toBe(false);
	expect(episodes(drivesOf('faults')).map(({ code, cleared }) => `${code} ${cleared}`)).toEqual([
		'P0A93 false',
		'P0420 false',
		'P0A93 true'
	]);
	expect(moves(drivesOf('year').slice(-40), 3).sag).toBeLessThan(-25);
});
