/** What the drives say about the car's health, checked, and what that means. The contract is in docs/architecture.md, "Health", and the reasons for the limits in docs/specs/health.md. */
import type { CarHealth } from '../bridge';
import type { ChartPoint } from './chart';
import { parseFaults } from './faultNames';
import { number, plural } from './format';
import { median, type History } from './history';
import type { IconName } from './icons';
import type { Reading } from './reading';
import { hotCoolant, lowVolts, normalTrim, trimText } from './troubles';
import { restingOf } from './twelveVolts';

export interface Average {
	n: number;
	avg: number;
}
/** One result of the car's own tests. Without `passed`, the test hasn't run. Without a unit, nobody here knows the scale. */
export interface Result {
	at: number;
	monitor: string;
	test: string;
	unit?: string;
	value: number;
	min?: number;
	max?: number;
	passed?: boolean;
}
export interface HealthDrive {
	id: string;
	from: number;
	to: number;
	movingS: number;
	outside?: Average;
	coolant?: {
		first: number;
		max: number;
		steady?: number;
		to60?: number;
		laterS: number;
		laterColdS: number;
		points: [seconds: number, celsius: number][];
	};
	trim?: { n: number; short: number; long: number };
	lambda?: Average;
	idle?: { n: number; gs: number; rpm: number };
	blocks?: { rest?: Average; work?: Average; max: number };
	milliohm?: number[];
	v12?: { n: number; min: number; max: number; avg: number; start?: number };
	heat: Partial<Record<'battery' | 'inverter' | 'mg1' | 'mg2' | 'inverterCoolant' | 'fan', number>>;
	pump?: [answers: number, stopped: number];
	ready?: { at: number; done: string[]; open: string[] };
	cleared?: [at: number, km: number];
	warmUps?: number;
	misfires?: number[];
}
export interface Health {
	fetchedAt?: number;
	problem?: string;
	/** Oldest first. */
	drives: HealthDrive[];
	/** The server's and the phone's own, oldest first. */
	results: Result[];
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown) =>
	typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown) => list(value).filter((it): it is string => typeof it === 'string');
const nums = (value: unknown, count: number): number[] | undefined => {
	const all = list(value);
	return all.length === count && all.every((it) => num(it) !== undefined)
		? (all as number[])
		: undefined;
};
/** All of these numbers, or nothing. */
function fields<K extends string>(value: unknown, ...keys: K[]): Record<K, number> | undefined {
	if (!isObject(value)) return undefined;
	const all = keys.map((key) => [key, num(value[key])] as const);
	return all.every(([, it]) => it !== undefined)
		? (Object.fromEntries(all) as Record<K, number>)
		: undefined;
}
const average = (value: unknown) => fields(value, 'n', 'avg');

function result(value: unknown): Result[] {
	if (!isObject(value)) return [];
	const [at, amount] = [num(value.ts), num(value.value)];
	const { monitor, test, unit, passed } = value;
	if (at === undefined || amount === undefined) return [];
	if (typeof monitor !== 'string' || typeof test !== 'string') return [];
	return [
		{
			at,
			monitor,
			test,
			unit: typeof unit === 'string' ? unit : undefined,
			value: amount,
			min: num(value.min),
			max: num(value.max),
			passed: typeof passed === 'boolean' ? passed : undefined
		}
	];
}

function coolant(value: unknown): HealthDrive['coolant'] {
	const all = fields(value, 'first', 'max', 'laterS', 'laterColdS');
	if (!all || !isObject(value)) return undefined;
	const points = list(value.points).flatMap((it) => {
		const point = nums(it, 2);
		return point ? [point as [number, number]] : [];
	});
	return { ...all, steady: num(value.steady), to60: num(value.to60), points };
}

function drive(value: unknown): HealthDrive[] {
	if (!isObject(value) || typeof value.id !== 'string') return [];
	const span = fields(value, 'from', 'to');
	if (!span) return [];
	const { blocks, v12, ready } = value;
	const widest = fields(blocks, 'max');
	const volts = fields(v12, 'n', 'min', 'max', 'avg');
	const heat = isObject(value.heat) ? value.heat : {};
	const readyAt = isObject(ready) ? num(ready.ts) : undefined;
	return [
		{
			id: value.id,
			...span,
			movingS: num(value.movingS) ?? 0,
			outside: average(value.outside),
			coolant: coolant(value.coolant),
			trim: fields(value.trim, 'n', 'short', 'long'),
			lambda: average(value.lambda),
			idle: fields(value.idle, 'n', 'gs', 'rpm'),
			blocks:
				widest && isObject(blocks)
					? { ...widest, rest: average(blocks.rest), work: average(blocks.work) }
					: undefined,
			milliohm: nums(value.milliohm, 8),
			v12: volts && isObject(v12) ? { ...volts, start: num(v12.start) } : undefined,
			heat: {
				battery: num(heat.battery),
				inverter: num(heat.inverter),
				mg1: num(heat.mg1),
				mg2: num(heat.mg2),
				inverterCoolant: num(heat.inverterCoolant),
				fan: num(heat.fan)
			},
			pump: nums(heat.pump, 2) as [number, number] | undefined,
			ready:
				isObject(ready) && readyAt !== undefined
					? { at: readyAt, done: words(ready.done), open: words(ready.open) }
					: undefined,
			cleared: nums(value.cleared, 2) as [number, number] | undefined,
			warmUps: num(value.warmUps),
			misfires: nums(value.misfires, 4)
		}
	];
}

/** Takes what it knows and leaves out the rest, so one odd drive can't break the page. */
export function readHealth(sent: CarHealth): Health {
	const drives = list(sent.drives)
		.flatMap(drive)
		.sort((a, b) => a.from - b.from);
	const all = [
		...list(sent.drives).flatMap((it) => (isObject(it) ? list(it.tests) : [])),
		...list(sent.tests)
	].flatMap(result);
	const unique = new Map(all.map((it) => [`${it.at} ${it.monitor} ${it.test}`, it]));
	return {
		fetchedAt: num(sent.fetchedAt),
		problem: typeof sent.problem === 'string' ? sent.problem : undefined,
		drives,
		results: [...unique.values()].sort((a, b) => a.at - b.at)
	};
}

/** `open`: too little to go by, or nobody knows a limit. */
export type State = 'bad' | 'watch' | 'open' | 'fine';
/** Where a normal range comes from. */
export type Source =
	| 'Toyota’s repair manual'
	| 'The car’s own limit'
	| 'The EU’s rules for inspections'
	| 'Owners on PriusChat'
	| 'Common in repair shops'
	| 'Battery makers'
	| 'This car’s own past'
	| 'SAE’s standard'
	| 'The app’s guess';
export type FindingId =
	| 'codes'
	| 'coolant'
	| 'egr'
	| 'misfires'
	| 'mixture'
	| 'lambda'
	| 'catalyst'
	| 'sensors'
	| 'idle'
	| 'blocks'
	| 'warmth'
	| 'twelve'
	| 'inverter'
	| 'checks';

export interface Finding {
	id: FindingId;
	name: string;
	icon: IconName;
	state: State;
	/** One or two words on the state. */
	verdict: string;
	value: string;
	/** When the value is from. Missing if it's live. */
	at?: number;
	range?: { text: string; source: Source };
	/** How many readings the verdict rests on. */
	basis: string;
	means: string;
	next: string;
	rows?: { label: string; value: string }[];
	trend?: { points: ChartPoint[]; unit: string; decimals: number; low?: number; high?: number };
	/** Another page of Service with more about it. */
	more?: { page: 'blocks' | 'faults' | 'twelve'; label: string };
}

const verdicts: Record<State, string> = {
	bad: 'Look into it',
	watch: 'Keep an eye on it',
	open: 'Not sure yet',
	fine: 'Fine'
};
/** One odd value isn't a fault: before so many readings agree, nothing is worse than “keep an eye on it”. */
const enough = 3;
const recent = 5;

const middle = (values: number[]) => median(values)!;
const on = (drives: number) => plural(drives, 'drive', 'drives');
const signed = (value: number, decimals = 0) => (value > 0 ? '+' : '') + number(value, decimals);
const minutes = (seconds: number) =>
	seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;

/** From how it was at first to how it is now, once there are enough drives for both. */
function drift(values: number[]): { before: number; now: number } | undefined {
	return values.length < 20
		? undefined
		: { before: middle(values.slice(0, 10)), now: middle(values.slice(-recent)) };
}

const that = (results: Result[], monitor: string, test: string) =>
	results.filter((it) => it.monitor === monitor && it.test === test && it.passed !== undefined);
const readings = (count: number, what = 'result') => `Based on ${plural(count, what, `${what}s`)}`;

/** Under this, soot is in the way. */
export const goodFlow = 14;
export const egrResults = (health: Health | null) => that(health?.results ?? [], '31', 'BD');

function egr(health: Health): Finding | undefined {
	const all = egrResults(health);
	const last = all.at(-1);
	if (!last) return undefined;
	const usual = middle(all.slice(-enough).map(({ value }) => value));
	const failed = all.slice(-enough).filter(({ passed }) => !passed).length;
	const isSure = all.length >= enough;
	const state: State =
		failed > 1 || (usual < 8 && isSure) ? 'bad' : failed || usual < goodFlow ? 'watch' : 'fine';
	return {
		id: 'egr',
		name: 'EGR flow',
		icon: 'engine',
		state,
		verdict: verdicts[state],
		value: `${number(last.value, 1)} kPa`,
		at: last.at,
		range: {
			text: `20 to 22 kPa after a cleaning, and 14 to 17 on cars that run fine. ${last.min === undefined ? 'The fault code P0401 comes near 1.' : `The car’s own limit, for the fault code P0401, is ${number(last.min, 1)}.`}`,
			source: 'Owners on PriusChat'
		},
		basis: readings(all.length),
		means: failed
			? 'The car’s own test failed: hardly any exhaust gets back into the engine.'
			: usual >= 18
				? 'Plenty of exhaust gets back into the engine, about as much as after a cleaning.'
				: usual >= goodFlow
					? 'There’s some soot in the way, and about as much gets through as on other cars that run fine.'
					: 'Soot lets less exhaust through than on most cars that run fine. The engine then burns hotter.',
		next:
			state === 'fine'
				? `Clean it once this stays under ${goodFlow}. The test measures the total only, so one of the four small holes in the intake manifold can be clogged without showing here.`
				: isSure
					? 'Plan a cleaning of the EGR valve, its cooler, and the four small holes in the intake manifold.'
					: 'Wait for a few more drives. If it stays low, clean the EGR valve, its cooler, and the four small holes in the intake manifold.',
		trend: {
			points: all.map(({ at, value }) => ({ at, value })),
			unit: 'kPa',
			decimals: 1,
			low: goodFlow
		}
	};
}

function catalyst(health: Health): Finding | undefined {
	const all = that(health.results, '21', 'A9');
	const last = all.at(-1);
	if (!last) return undefined;
	const failed = all.slice(-enough).filter(({ passed }) => !passed).length;
	const state: State = failed > 1 ? 'bad' : failed ? 'watch' : 'fine';
	return {
		id: 'catalyst',
		name: 'Catalyst',
		icon: 'car',
		state,
		verdict: verdicts[state],
		value: number(last.value, 3),
		at: last.at,
		range:
			last.min === undefined
				? undefined
				: { text: `At least ${number(last.min, 3)}.`, source: 'The car’s own limit' },
		basis: readings(all.length),
		means: failed
			? 'By the car’s own test, it stores too little oxygen to clean the exhaust well.'
			: 'It stores enough oxygen to clean the exhaust, by the car’s own test. Other owners’ cars mostly read right above the limit too, for years, so being close is no warning.',
		next: failed
			? 'Look for leaks in the exhaust, and for oil that the engine burns, before you pay for a new one. The fault code would be P0420.'
			: 'Nothing to do. A steady fall over months would mean something, a single value doesn’t.',
		trend: {
			points: all.map(({ at, value }) => ({ at, value })),
			unit: '',
			decimals: 3,
			low: last.min
		}
	};
}

/** SAE J1979 names the tests up to 0C. The others are Toyota's, named as in its repair manual. */
const sensorTests: Record<string, string> = {
	'01 8E': 'Front sensor, how much it has aged',
	'01 91': 'Front sensor, current',
	'02 07': 'Rear sensor, lowest voltage',
	'02 08': 'Rear sensor, highest voltage',
	'02 8F': 'Rear sensor, oxygen stored'
};
export function resultText({ value, unit }: Result): string {
	const decimals =
		Math.abs(value) >= 100 || Number.isInteger(value) ? 0 : Math.abs(value) >= 10 ? 1 : 2;
	return `${number(value, decimals)}${unit ? ` ${unit}` : ''}`;
}
const limits = ({ min, max }: Result) => {
	const text = (value: number) => resultText({ value } as Result);
	if (min !== undefined && max !== undefined) return `${text(min)} to ${text(max)}`;
	if (min !== undefined) return `${text(min)} or more`;
	return max === undefined ? 'no limit' : `up to ${text(max)}`;
};
const rowOf = (name: string, it: Result) => ({
	label: name,
	value: `${it.passed === undefined ? 'hasn’t run' : resultText(it)}, ${it.passed === false ? 'failed' : 'limit'}: ${limits(it)}`
});

function sensors(health: Health): Finding | undefined {
	const latest = Object.entries(sensorTests).flatMap(([key, name]) => {
		const all = that(health.results, ...(key.split(' ') as [string, string]));
		return all.length ? [{ name, all, last: all.at(-1)! }] : [];
	});
	if (!latest.length) return undefined;
	const failed = latest.filter(({ last }) => !last.passed);
	const twice = failed.some(({ all }) => all.filter(({ passed }) => !passed).length > 1);
	const state: State = twice ? 'bad' : failed.length ? 'watch' : 'fine';
	return {
		id: 'sensors',
		name: 'Oxygen sensors',
		icon: 'gauge',
		state,
		verdict: verdicts[state],
		value: failed.length
			? `${number(failed.length)} of ${number(latest.length)} failed`
			: `All ${number(latest.length)} passed`,
		at: Math.max(...latest.map(({ last }) => last.at)),
		range: { text: 'Each test has its own, below.', source: 'The car’s own limit' },
		basis: readings(latest.reduce((sum, { all }) => sum + all.length, 0)),
		means: failed.length
			? `The car’s own test of this one failed: ${failed.map(({ name }) => name.toLowerCase()).join(', ')}.`
			: 'Both sensors, before and after the catalyst, answer the way the car expects.',
		next: failed.length
			? 'Check the sensor’s plug and wires first, then the exhaust for leaks. A worn front sensor also raises the fuel consumption.'
			: 'Nothing to do.',
		rows: latest.map(({ name, last }) => rowOf(name, last))
	};
}

const cylinders = ['A2', 'A3', 'A4', 'A5'];
/** In a drive, on one cylinder. */
const manyMisfires = 10;
function misfires(health: Health): Finding | undefined {
	const last = cylinders.map((monitor) => that(health.results, monitor, '0C').at(-1));
	const usual = cylinders.map((monitor) => that(health.results, monitor, '0B').at(-1));
	const counted = health.drives.filter((it) => it.misfires);
	const running = counted.at(-1);
	if (![...last, ...usual].some(Boolean) && !running) return undefined;
	const now = cylinders.map((_, i) => Math.max(last[i]?.value ?? 0, running?.misfires?.[i] ?? 0));
	const often = usual.map((it) => it?.value ?? 0);
	const most = Math.max(...often) > 0 ? often : now;
	const worst = most.indexOf(Math.max(...most));
	const state: State =
		Math.max(...often) > 5 * manyMisfires
			? 'bad'
			: Math.max(...often, ...now) > manyMisfires
				? 'watch'
				: 'fine';
	const drives = that(health.results, 'A1', '0C');
	const total = now.reduce((sum, it) => sum + it, 0);
	return {
		id: 'misfires',
		name: 'Misfires',
		icon: 'bolt',
		state,
		verdict: verdicts[state],
		value: total ? `${number(total)}, most in cylinder ${worst + 1}` : 'None',
		at: Math.max(
			...[...last, ...usual].map((it) => it?.at ?? 0),
			running?.ready?.at ?? running?.to ?? 0
		),
		range: {
			text: `None is normal, and a few now and then are harmless. Over ${manyMisfires} a drive in one cylinder is worth a look.`,
			source: 'The app’s guess'
		},
		basis: `Based on the car’s counts of its last drive, and its averages over ten${counted.length ? `. The app watched the running count on ${on(counted.length)}` : ''}`,
		means:
			state === 'fine'
				? 'All four cylinders fire the way they should.'
				: `Cylinder ${worst + 1} doesn’t always fire. A worn spark plug or ignition coil does that first.`,
		next:
			state === 'fine'
				? 'Nothing to do.'
				: `Swap the spark plug and the coil of cylinder ${worst + 1} with another one’s. If the misfires move along, that part is it. If they come at cold starts and the coolant level falls, have the head gasket checked soon.`,
		rows: cylinders.map((_, i) => ({
			label: `Cylinder ${i + 1}`,
			value: `${number(now[i])} last drive, ${number(often[i])} on average`
		})),
		trend: {
			points: drives.map(({ at, value }) => ({ at, value })),
			unit: '',
			decimals: 0,
			high: manyMisfires
		}
	};
}

function mixture(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.trim && it.trim.n >= 2);
	const last = drives.at(-1);
	if (!last) return undefined;
	const total = ({ trim }: HealthDrive) => trim!.short + trim!.long;
	const usual = middle(drives.slice(-recent).map(total));
	const isFar = Math.abs(usual) > normalTrim;
	const isSure = drives.length >= enough;
	const state: State = isSure
		? Math.abs(usual) > 2 * normalTrim
			? 'bad'
			: isFar
				? 'watch'
				: 'fine'
		: 'open';
	return {
		id: 'mixture',
		name: 'Fuel mixture',
		icon: 'droplet-half',
		state,
		verdict: verdicts[state],
		value: trimText(total(last)),
		at: last.to,
		range: { text: `Within ${normalTrim}% either way.`, source: 'Common in repair shops' },
		basis: `Based on ${on(drives.length)}, each with a warm engine${isSure ? '' : `. It takes ${enough}`}`,
		means: !isFar
			? 'The engine hardly has to correct its fuel, so air, fuel, and sensors agree.'
			: usual > 0
				? 'The engine adds a lot of fuel. Without that, it would get too much air.'
				: 'The engine takes a lot of fuel away. Without that, it would get too much.',
		next: !isFar
			? 'Nothing to do.'
			: usual > 0
				? 'Look for a leak in the intake or the exhaust, and clean the air flow sensor. Weak fuel pressure is next.'
				: 'Look for a leaking injector, or a tired front oxygen sensor.',
		rows: [
			{ label: 'At the moment', value: `${signed(last.trim!.short, 1)}%` },
			{ label: 'Learned over time', value: `${signed(last.trim!.long, 1)}%` }
		],
		trend: {
			points: drives.map((it) => ({ at: it.to, value: total(it) })),
			unit: '%',
			decimals: 0,
			low: -normalTrim,
			high: normalTrim
		}
	};
}

function lambda(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.lambda);
	const last = drives.at(-1);
	if (!last) return undefined;
	const usual = middle(drives.slice(-recent).map((it) => it.lambda!.avg));
	const isOff = usual < 0.97 || usual > 1.03;
	const isSure = drives.length >= enough;
	const state: State = !isSure ? 'open' : isOff ? 'watch' : 'fine';
	return {
		id: 'lambda',
		name: 'Lambda',
		icon: 'adjustments',
		state,
		verdict: verdicts[state],
		value: number(last.lambda!.avg, 2),
		at: last.to,
		range: { text: '0.97 to 1.03.', source: 'The EU’s rules for inspections' },
		basis: `Based on ${on(drives.length)}${isSure ? '' : `. It takes ${enough}`}`,
		means: !isOff
			? 'Air and fuel are balanced: 1 is the exact mix.'
			: usual > 1
				? 'There’s more air than the fuel needs.'
				: 'There’s more fuel than the air can burn.',
		next: `${isOff ? 'See the fuel mixture, too. ' : ''}The car measures this ahead of the catalyst, and an inspection at the tailpipe, where a leak in the exhaust adds air.`,
		trend: {
			points: drives.map((it) => ({ at: it.to, value: it.lambda!.avg })),
			unit: '',
			decimals: 2,
			low: 0.97,
			high: 1.03
		}
	};
}

/** Where the thermostat starts to open. */
export const thermostatC = 80;
/** Long enough on the road for any engine to get warm, and seen for long enough after that. */
export const isLong = ({ movingS, coolant }: HealthDrive) =>
	movingS >= 900 && !!coolant && coolant.laterS >= 480;

function coolantFinding(health: Health): Finding | undefined {
	const known = health.drives.filter((it) => it.coolant);
	const last = known.at(-1);
	if (!last) return undefined;
	const long = known.filter((it) => isLong(it) && it.coolant!.steady !== undefined);
	const newest = long.slice(-recent);
	const steady = newest.length ? middle(newest.map((it) => it.coolant!.steady!)) : undefined;
	const best = Math.max(...known.map((it) => it.coolant!.steady ?? -Infinity));
	const hot = Math.max(...known.slice(-recent).map((it) => it.coolant!.max));
	const isCold = steady !== undefined && steady < thermostatC;
	const state: State =
		hot >= hotCoolant
			? 'bad'
			: long.length < enough || steady === undefined
				? 'open'
				: isCold
					? 'bad'
					: 'fine';
	const later = newest.reduce((sum, it) => sum + it.coolant!.laterS, 0);
	const cold = newest.reduce((sum, it) => sum + it.coolant!.laterColdS, 0);
	const warmed = known.filter((it) => it.coolant!.to60 !== undefined).at(-1);
	return {
		id: 'coolant',
		name: 'Engine temperature',
		icon: 'temperature',
		state,
		verdict: verdicts[state],
		value:
			steady !== undefined
				? `${number(long.at(-1)!.coolant!.steady!)} °C`
				: best > -Infinity
					? `${number(best)} °C so far`
					: `${number(last.coolant!.max)} °C at most`,
		at: (steady !== undefined ? long.at(-1)! : last).to,
		range: {
			text: 'The thermostat opens at 80 to 84 °C, so a warm engine stays at about that or above.',
			source: 'Toyota’s repair manual'
		},
		basis: long.length
			? `Based on ${plural(long.length, 'long drive', 'long drives')} of ${number(known.length)}${long.length < enough ? `. It takes ${enough}` : ''}`
			: `None of ${on(known.length)} was long enough. It takes ${enough} with 15 minutes on the road`,
		means:
			hot >= hotCoolant
				? `The coolant got to ${number(hot)} °C, which is too hot.`
				: state === 'open'
					? 'On a short drive, no engine has to get that warm, and in winter the heater cools it on top of that. So this can’t tell yet whether the thermostat closes.'
					: isCold
						? 'Even on long drives, the engine stays cooler than where its thermostat opens. So the thermostat most likely doesn’t close.'
						: 'The engine gets warm and stays warm, so the thermostat closes and opens the way it should.',
		next:
			hot >= hotCoolant
				? 'Check the coolant level with a cold engine, then the electric water pump and the radiator’s fans. Don’t drive on with a hot engine.'
				: state === 'open'
					? 'Drive for half an hour or more without long stops. Meanwhile, feel the upper radiator hose on the way: if it gets warm long before the engine does, the thermostat is open.'
					: isCold
						? 'Have the thermostat changed. A cool engine burns more fuel and wears faster, and the fault code would be P0128.'
						: 'Nothing to do.',
		rows: [
			...(warmed
				? [
						{
							label: 'Warm-up to 60 °C',
							value: `${minutes(warmed.coolant!.to60!)}, from ${number(warmed.coolant!.first)} °C`
						}
					]
				: []),
			...(later
				? [
						{
							label: 'Below 80 °C, after ten minutes',
							value: `${number((cold / later) * 100)}% of the time`
						}
					]
				: [])
		],
		trend: {
			points: long.map((it) => ({ at: it.to, value: it.coolant!.steady })),
			unit: '°C',
			decimals: 0,
			low: thermostatC
		}
	};
}

function idle(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.idle);
	const last = drives.at(-1);
	if (!last) return undefined;
	const change = drift(drives.map((it) => it.idle!.gs));
	const isOther = !!change && Math.abs(change.now / change.before - 1) > 0.3;
	const state: State = isOther ? 'watch' : 'open';
	return {
		id: 'idle',
		name: 'Air flow at idle',
		icon: 'air-filter',
		state,
		verdict: isOther ? verdicts.watch : 'No limit known',
		value: `${number(last.idle!.gs, 1)} g/s`,
		at: last.to,
		range: {
			text: change
				? `About ${number(change.before, 1)} g/s on the first drives.`
				: 'After 20 drives, the app compares it with the first ones.',
			source: 'This car’s own past'
		},
		basis: `Based on ${on(drives.length)}, standing with a warm engine at about ${number(last.idle!.rpm)} rpm`,
		means: isOther
			? 'It changed a lot since the first drives.'
			: 'The engine also charges the battery while it idles, so this goes up and down, and only a lasting change says something.',
		next: isOther
			? 'Look at the engine’s air filter, and clean the air flow sensor.'
			: 'Nothing to do.',
		trend: {
			points: drives.map((it) => ({ at: it.to, value: it.idle!.gs })),
			unit: 'g/s',
			decimals: 1
		}
	};
}

const volts = (mv: number) => `${number(mv / 1000, 2)} V`;
function blocks(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.blocks);
	const last = drives.at(-1);
	if (!last) return undefined;
	const rest = drives.filter((it) => it.blocks!.rest);
	const change = drift(rest.map((it) => it.blocks!.rest!.avg));
	const isWider = !!change && change.now > 1.5 * change.before && change.now - change.before > 50;
	const state: State = isWider ? 'watch' : change ? 'fine' : 'open';
	const { rest: resting, work, max } = last.blocks!;
	const ohms = health.drives.flatMap((it) => (it.milliohm ? [it.milliohm] : []));
	const isConstant = new Set(ohms.flat()).size === 1;
	return {
		id: 'blocks',
		name: 'Battery blocks',
		icon: 'battery-3',
		state,
		verdict: change ? verdicts[state] : 'No limit known',
		value: `${volts(resting?.avg ?? max)} apart`,
		at: last.to,
		range: {
			text: change
				? `About ${volts(change.before)} at rest on the first drives.`
				: 'Nobody publishes a limit for this lithium battery. After 20 drives, the app compares it with the first ones.',
			source: 'This car’s own past'
		},
		basis: `Based on ${on(drives.length)}`,
		means: isWider
			? 'The blocks drift apart, so one of them ages faster than the others.'
			: 'That’s from the lowest to the highest of the eight blocks. A weak one would fall behind, mostly under load.',
		next: isWider
			? 'See which block falls behind, and clean the battery’s fan and its filter.'
			: 'Nothing to do.',
		rows: [
			...(resting ? [{ label: 'At rest', value: volts(resting.avg) }] : []),
			...(work ? [{ label: 'Under load, from 15 A', value: volts(work.avg) }] : []),
			{ label: 'The most on that drive', value: volts(max) },
			...(ohms.length
				? [
						{
							label: 'Resistance, by the car',
							value: isConstant
								? `always ${number(ohms[0][0])} mΩ, so probably not measured`
								: `${number(Math.min(...ohms.at(-1)!))} to ${number(Math.max(...ohms.at(-1)!))} mΩ`
						}
					]
				: [])
		],
		trend: {
			points: rest.map((it) => ({ at: it.to, value: it.blocks!.rest!.avg / 1000 })),
			unit: 'V',
			decimals: 2
		},
		more: { page: 'blocks', label: 'Each block' }
	};
}

const warmBattery = 45;
function warmth(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.heat.battery !== undefined);
	const last = drives.at(-1);
	if (!last) return undefined;
	const hot = drives.slice(-recent).filter((it) => it.heat.battery! > warmBattery).length;
	const state: State = hot ? 'watch' : 'fine';
	const fan = last.heat.fan;
	return {
		id: 'warmth',
		name: 'Battery temperature',
		icon: 'car-fan',
		state,
		verdict: verdicts[state],
		value: `${number(last.heat.battery!)} °C`,
		at: last.to,
		range: { text: `Up to ${warmBattery} °C.`, source: 'The app’s guess' },
		basis: `Based on ${on(drives.length)}`,
		means: hot
			? `The hybrid battery got over ${warmBattery} °C on ${number(hot)} of the last ${on(Math.min(recent, drives.length))}. Heat ages it.`
			: 'The hybrid battery stays cool.',
		next: hot
			? 'Clean the battery’s fan and its filter, and keep the air vent next to the rear seat free.'
			: 'Nothing to do. The hottest days of the summer say more than the winter.',
		rows: fan === undefined ? [] : [{ label: 'The fan’s highest level', value: number(fan) }],
		trend: {
			points: drives.map((it) => ({ at: it.to, value: it.heat.battery })),
			unit: '°C',
			decimals: 0,
			high: warmBattery
		}
	};
}

/** By the two battery makers' tables, that's about half full. */
const restedVolts = 12.3;
const chargedVolts = 13.5;
function twelve(health: Health, history: History | null, own: Reading): Finding | undefined {
	const drives = health.drives.filter((it) => it.v12);
	const last = drives.at(-1);
	const rests = restingOf(history?.adapter ?? []).filter(({ full }) => full);
	const rest = rests.at(-1);
	if (!last && !rest) return undefined;
	const low = rests.slice(-enough).filter((it) => it.volts < restedVolts).length;
	const weak = drives.slice(-enough).filter((it) => it.v12!.avg < chargedVolts).length;
	const isEmpty = own.kind === 'live' && (own.num ?? Infinity) < lowVolts;
	const state: State =
		isEmpty || low >= enough || weak >= enough
			? 'bad'
			: low || weak
				? 'watch'
				: rests.length < enough
					? 'open'
					: 'fine';
	const starts = drives.filter((it) => it.v12!.start !== undefined);
	return {
		id: 'twelve',
		name: '12 V battery',
		icon: 'battery-automotive',
		state,
		verdict: state === 'open' ? 'Charging is fine' : verdicts[state],
		value: rest ? `${number(rest.volts, 1)} V at rest` : `${number(last!.v12!.avg, 1)} V charging`,
		at: rest?.at ?? last!.to,
		range: {
			text: `${number(restedVolts, 1)} V or more after four hours at rest, which is half full or better, and ${number(chargedVolts, 1)} to 15 V while the car is on.`,
			source: 'Battery makers'
		},
		basis: `Based on ${plural(rests.length, 'reading', 'readings')} at rest and ${on(drives.length)}`,
		means:
			weak && !low
				? 'The car charges it with less than it should.'
				: low || isEmpty
					? 'It’s low, even after a rest. An old one can leave you standing without any warning from the hybrid system.'
					: rests.length < enough
						? 'The car charges it well. Whether it also holds that shows only after a night at rest.'
						: 'It holds its charge, and the car charges it well.',
		next:
			low || isEmpty
				? 'Charge it with a charger. If it’s low again a few days later, change it.'
				: weak
					? 'Measure at the battery itself. Then look at its terminals, and at the converter in the inverter.'
					: rests.length < enough
						? 'Now and then, open the app next to the car before you switch it on in the morning. The adapter measures the battery then.'
						: 'Nothing to do.',
		rows: last
			? [
					{
						label: 'While the car was on',
						value: `${number(last.v12!.min, 1)} to ${number(last.v12!.max, 1)} V`
					},
					...(starts.length
						? [
								{
									label: 'Lowest at the start',
									value: `${number(starts.at(-1)!.v12!.start!, 1)} V`
								}
							]
						: [])
				]
			: [],
		trend: rests.length
			? {
					points: rests.map(({ at, volts }) => ({ at, value: volts })),
					unit: 'V',
					decimals: 1,
					low: restedVolts
				}
			: {
					points: drives.map((it) => ({ at: it.to, value: it.v12!.avg })),
					unit: 'V',
					decimals: 1,
					low: chargedVolts
				},
		more: { page: 'twelve', label: 'All its readings' }
	};
}

const heatLimits = { inverter: 65, mg1: 110, mg2: 110, inverterCoolant: 60 };
function inverter(health: Health): Finding | undefined {
	const keys = Object.keys(heatLimits) as (keyof typeof heatLimits)[];
	const drives = health.drives.filter((it) => keys.some((key) => it.heat[key] !== undefined));
	const last = drives.at(-1);
	if (!last) return undefined;
	const newest = drives.slice(-recent);
	const hot = newest.filter((it) =>
		keys.some((key) => (it.heat[key] ?? 0) > heatLimits[key])
	).length;
	const pumps = drives.flatMap((it) => (it.pump ? [it.pump] : []));
	const [answers, stopped] = pumps
		.slice(-recent)
		.reduce(([a, b], [n, still]) => [a + n, b + still], [0, 0]);
	const isStill = stopped > answers / 2;
	const state: State = isStill && answers >= enough ? 'bad' : hot || isStill ? 'watch' : 'fine';
	const names = {
		inverter: 'Inverter',
		mg1: 'Generator (MG1)',
		mg2: 'Motor (MG2)',
		inverterCoolant: 'The inverter’s coolant'
	};
	const latest = (key: keyof typeof heatLimits) =>
		drives.findLast((it) => it.heat[key] !== undefined)?.heat[key];
	const hottest = (it: HealthDrive) => Math.max(...keys.map((key) => it.heat[key] ?? -Infinity));
	return {
		id: 'inverter',
		name: 'Inverter and motors',
		icon: 'circuit-motor',
		state,
		verdict: verdicts[state],
		value: `${number(hottest(last))} °C at most`,
		at: last.to,
		range: {
			text: `Inverter up to ${heatLimits.inverter} °C, its coolant up to ${heatLimits.inverterCoolant}, motors up to ${heatLimits.mg1}.`,
			source: 'The app’s guess'
		},
		basis: `Based on ${on(drives.length)}`,
		means: isStill
			? 'The water pump that cools the inverter stood still when the car was asked.'
			: hot
				? `Something got hotter than usual on ${number(hot)} of the last ${on(newest.length)}.`
				: 'Everything in the hybrid drive stays cool.',
		next:
			isStill || hot
				? 'Look into the inverter’s coolant tank while the car is READY: the coolant has to swirl. If it stands still, the pump has to be changed soon, or the car stops with a warning.'
				: 'Nothing to do.',
		rows: [
			...keys.flatMap((key) => {
				const value = latest(key);
				return value === undefined ? [] : [{ label: names[key], value: `${number(value)} °C` }];
			}),
			...(answers
				? [
						{
							label: 'The inverter’s water pump',
							value: `ran in ${number(answers - stopped)} of ${plural(answers, 'answer', 'answers')}`
						}
					]
				: [])
		],
		trend: {
			points: drives.map((it) => ({ at: it.to, value: hottest(it) })),
			unit: '°C',
			decimals: 0
		}
	};
}

const checkNames: Record<string, string> = {
	misfire: 'Misfires',
	fuel: 'Fuel system',
	components: 'Sensors and wiring',
	catalyst: 'Catalyst',
	'heated-catalyst': 'Heated catalyst',
	'fuel-vapor': 'Fuel vapor',
	'secondary-air': 'Secondary air',
	'oxygen-sensor': 'Oxygen sensors',
	'oxygen-heater': 'Oxygen sensor heaters',
	egr: 'EGR'
};
function checks(health: Health): Finding | undefined {
	const drives = health.drives.filter((it) => it.ready);
	const last = drives.at(-1)?.ready;
	if (!last) return undefined;
	const total = last.done.length + last.open.length;
	const km = health.drives.findLast((it) => it.cleared)?.cleared?.[1];
	const warmUps = health.drives.findLast((it) => it.warmUps !== undefined)?.warmUps;
	// By then, the car has had the time for all of them.
	const isLate = (km ?? 0) > 500 && (warmUps ?? 0) > 20;
	const state: State = !last.open.length ? 'fine' : isLate ? 'watch' : 'open';
	const named = (all: string[]) => all.map((it) => checkNames[it] ?? it).join(', ');
	return {
		id: 'checks',
		name: 'The car’s self-checks',
		icon: 'list-check',
		state,
		verdict: verdicts[state],
		value: last.open.length
			? `${number(last.open.length)} of ${number(total)} not done`
			: `All ${number(total)} done`,
		at: last.at,
		range: {
			text: 'All done. Until then, a fault can hide, and an inspection that reads the car’s computer may turn you away.',
			source: 'SAE’s standard'
		},
		basis: `Based on ${on(drives.length)}`,
		means: !last.open.length
			? 'Since the fault codes were last cleared, the car has been through all of its checks. So no codes really means no codes.'
			: isLate
				? 'Some checks still aren’t through, long after the codes were cleared. Something may keep them from running.'
				: 'The codes were cleared not long ago, and the car isn’t through all of its checks yet. So a fault could still be hidden.',
		next: last.open.length
			? 'Drive for a week or two, also at a steady 60 to 90 km/h with a warm engine, before you go to an inspection.'
			: 'Nothing to do. Clearing codes, or a disconnected 12 V battery, starts them over.',
		rows: [
			...(last.open.length ? [{ label: 'Not done', value: named(last.open) }] : []),
			{ label: 'Done', value: named(last.done) || 'None' },
			...(km === undefined
				? []
				: [{ label: 'Since the codes were cleared', value: `${number(km)} km` }]),
			...(warmUps === undefined ? [] : [{ label: 'Warm-ups since then', value: number(warmUps) }])
		]
	};
}

/** What the car says now, or said last. */
export interface Now {
	codes: Reading;
	pending: Reading;
	lamp: Reading;
	/** The car's own 12 V. */
	volts: Reading;
	now: number;
}
function codes({ codes, pending, lamp, now }: Now, history: History | null): Finding | undefined {
	if (codes.kind === 'missing') return undefined;
	const all = parseFaults(codes.text ?? '');
	const unsure = new Set(
		pending.kind === 'missing' ? [] : parseFaults(pending.text ?? '').map(({ code }) => code)
	);
	const sure = all.filter(({ code }) => !unsure.has(code));
	const isLit = lamp.kind !== 'missing' && lamp.text === 'on';
	const state: State = sure.length || isLit ? 'bad' : all.length ? 'watch' : 'fine';
	const drives = history?.drives.filter((it) => it.codes.length).length ?? 0;
	return {
		id: 'codes',
		name: 'Fault codes',
		icon: 'alert-triangle',
		state,
		verdict: verdicts[state],
		value: all.length ? all.map(({ code }) => code).join(', ') : isLit ? 'Light on' : 'None',
		at: codes.kind === 'old' ? now - codes.age : undefined,
		basis: drives ? `Based on ${on(drives)} that asked` : 'Based on the last answer',
		means: sure.length
			? 'The car is sure about these. Their names say where to look.'
			: isLit
				? 'The engine light is on, and the car didn’t say why.'
				: all.length
					? 'The car has noticed something once, and isn’t sure yet. If it comes again, the engine light goes on.'
					: 'The engine’s and the hybrid system’s computers have nothing to complain about. Brakes and airbags have codes of their own.',
		next:
			all.length || isLit
				? 'Look up the code before you clear it: clearing also deletes what the car learned.'
				: 'Nothing to do.',
		rows: all.map(({ code, name }) => ({
			label: name,
			value: unsure.has(code) ? `${code}, not sure yet` : code
		})),
		more: { page: 'faults', label: 'All codes so far' }
	};
}

const order: State[] = ['bad', 'watch', 'open', 'fine'];

/** The worst first. */
export function findings(health: Health, history: History | null, now: Now): Finding[] {
	return [
		codes(now, history),
		coolantFinding(health),
		egr(health),
		misfires(health),
		mixture(health),
		blocks(health),
		twelve(health, history, now.volts),
		inverter(health),
		catalyst(health),
		sensors(health),
		lambda(health),
		warmth(health),
		idle(health),
		checks(health)
	]
		.filter((it) => it !== undefined)
		.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
}

const waiting: Record<FindingId, [name: string, why: string]> = {
	codes: ['Fault codes', 'The car gets asked on every drive.'],
	coolant: ['Engine temperature', 'Comes with the first drive.'],
	egr: ['EGR flow', 'The car tests it on the road, with a warm engine.'],
	misfires: ['Misfires', 'The car counts them on every drive.'],
	mixture: ['Fuel mixture', 'Needs a drive with a warm engine.'],
	lambda: ['Lambda', 'Needs a drive with a warm engine.'],
	catalyst: ['Catalyst', 'The car tests it on the road, with a warm engine.'],
	sensors: ['Oxygen sensors', 'The car tests them on the road, with a warm engine.'],
	idle: ['Air flow at idle', 'Needs a warm engine that runs while the car stands.'],
	blocks: ['Battery blocks', 'Comes with the first drive.'],
	warmth: ['Battery temperature', 'Comes with the first drive.'],
	twelve: ['12 V battery', 'Comes with the first drive.'],
	inverter: ['Inverter and motors', 'Comes with the first drive.'],
	checks: ['The car’s self-checks', 'Comes with the next drive.']
};
/** What this car has been asked and didn't tell. */
const never: [name: string, why: string][] = [
	['Valve timing', 'This car doesn’t list a self-test for it.'],
	[
		'Oil pressure and temperature',
		'No answer that anybody understands yet. The dashboard’s red light still warns.'
	]
];
/** What there's no word on, and why. */
export const missing = (found: Finding[]) => [
	...Object.entries(waiting).flatMap(([id, it]) => (found.some((f) => f.id === id) ? [] : [it])),
	...never
];

/** Results of tests that no card is about. Nobody may know what they mean, but a failed one is worth a look. */
export function otherResults(health: Health): { label: string; value: string }[] {
	const known = new Set(['31 BD', '21 A9', ...Object.keys(sensorTests)]);
	const latest = new Map(health.results.map((it) => [`${it.monitor} ${it.test}`, it]));
	return [...latest].flatMap(([key, it]) =>
		known.has(key) || /^A[1-5]$/.test(it.monitor) ? [] : [rowOf(`Self-test ${key}`, it)]
	);
}

/** Service's row, in a few words. */
export function summary(found: Finding[]): { text: string; state: State } {
	const count = (state: State) => found.filter((it) => it.state === state).length;
	if (count('bad')) return { text: `${number(count('bad'))} to look into`, state: 'bad' };
	if (count('watch'))
		return { text: `${number(count('watch'))} to keep an eye on`, state: 'watch' };
	return { text: found.length ? 'Nothing stands out' : 'Nothing known yet', state: 'fine' };
}
