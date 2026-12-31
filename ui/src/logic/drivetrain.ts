/**
 * What the engine, the generator, and the motor do right now, from readings that come one after the other. The gears tie the three speeds
 * together, so two of them always give the third: that fills one that's missing or late, and finds readings that can't be true together.
 *
 * All speeds are in turns a minute, positive in the way that drives the car forward. A power is positive when it pushes.
 */
import type { CarState } from '../bridge';
import { liveText, read, recentNum } from './reading';

/**
 * The gears of the 1.8-liter hybrids of this generation, as Toyota and Oak Ridge National Laboratory's teardown of the 2010 Prius have published them,
 * with the longer final drive of the Prius v and Plus.
 */
const teeth = { sun: 30, ring: 78 };
const reduction = 58 / 22;
const finalDrive = 3.703;
/** How far a 205/60 R16 rolls in one turn, in meters, pressed flat a bit by the car. */
const rolls = 1.984;
export const ringPerKmh = (1000 / 60 / rolls) * finalDrive;
export const motorPerKmh = ringPerKmh * reduction;
const whole = teeth.sun + teeth.ring;

/** The engine turns the planets' carrier, the generator is on the sun, and the ring goes to the wheels. */
export const generatorOf = (engine: number, ring: number) =>
	(whole * engine - teeth.ring * ring) / teeth.sun;
export const engineOf = (generator: number, ring: number) =>
	(teeth.sun * generator + teeth.ring * ring) / whole;
/** The generator holds against the engine with this share of its torque. That's why the one tells the other. */
const sunShare = teeth.sun / whole;

export type Machine = 'engine' | 'generator' | 'motor';
/** `gears`: nobody measured it just now, the others say it. */
export type Source = 'car' | 'gears';
export interface Turning {
	rpm: number;
	source: Source;
}
export interface Drivetrain {
	/**
	 * `live`: it shows what goes on. `waiting`: too little has come yet, or it's too old. `doubtful`: the last few readings contradict each
	 * other, so none of them deserves to be believed.
	 */
	state: 'live' | 'waiting' | 'doubtful';
	engine?: Turning;
	/** Backward, it's negative. */
	ring?: number;
	generator?: Turning;
	motor?: Turning;
	/** In kW, by its torque at the speed of that moment. Missing while its torque is too old. */
	kw: Partial<Record<Machine, number>>;
	/** Whether the engine burns petrol. It may also only be dragged along. Missing when nobody can tell. */
	burns?: boolean;
	/** What nobody has heard for too long, and the others can't tell. */
	missing: ('speed' | 'engine')[];
}

interface Heard {
	at: number;
	value: number;
}
/** What has to be remembered from one reading to the next. */
export interface Memory {
	speed: Heard[];
	engine: Heard[];
	/** Those that wait for the reading after them, to be compared with what the others did meanwhile. */
	unchecked: { of: 'generator' | 'motor'; at: number; value: number }[];
	/** The last of each that's been taken in. */
	seen: Record<string, number>;
	/** So many in a row that didn't fit, of each motor by itself: the other one may be fine. */
	strikes: { generator: number; motor: number };
	kw: Partial<Record<Machine, Heard>>;
}
export const noMemory: Memory = {
	speed: [],
	engine: [],
	unchecked: [],
	seen: {},
	strikes: { generator: 0, motor: 0 },
	kw: {}
};

/** In ms: how long two readings may lie apart to still say what was between them. */
const apart = 4000;
/** A torque comes every three seconds or so. Older than this, it says nothing about now. */
const torqueFor = 7000;
/** The speed comes as whole km/h, rounded down, and a tire's size changes with its tread. */
const loose = { kmh: 1.5, share: 0.04, rpm: 200 };
/** One odd reading is a hiccup. */
const most = 3;
/** Slower than this, the engine isn't running by itself. */
const runs = 400;

/** From the reading before `at` to the one after it: what the value was in between, at least and at most. */
function around(list: Heard[], at: number): [number, number] | 'later' | undefined {
	const after = list.find((one) => one.at >= at);
	const before = list.findLast((one) => one.at <= at);
	if (!after) return before && at - before.at < apart ? 'later' : undefined;
	if (!before || after.at - before.at > apart) return undefined;
	return [Math.min(before.value, after.value), Math.max(before.value, after.value)];
}

/** Whether a generator's or motor's speed can be true next to the others. `undefined`: nothing to compare it with. */
function fits(
	{ speed, engine }: Pick<Memory, 'speed' | 'engine'>,
	{ of, at, value }: Memory['unchecked'][number]
): boolean | 'later' | undefined {
	const kmh = around(speed, at);
	if (kmh === undefined || kmh === 'later') return kmh;
	const slack = loose.kmh + loose.share * Math.max(Math.abs(kmh[0]), Math.abs(kmh[1]));
	const [slow, fast] = [kmh[0] - slack, kmh[1] + slack];
	if (of === 'motor')
		return value > slow * motorPerKmh - loose.rpm && value < fast * motorPerKmh + loose.rpm;
	const rpm = around(engine, at);
	if (rpm === undefined || rpm === 'later') return rpm;
	const least = generatorOf(rpm[0], fast * ringPerKmh);
	const highest = generatorOf(rpm[1], slow * ringPerKmh);
	return value > least - loose.rpm && value < highest + loose.rpm;
}

/** Takes in what's new in the state, and says what's going on. `memory` is what came back the last time. */
export function nextDrivetrain(
	memory: Memory,
	state: CarState | null,
	now: number
): { memory: Memory; drivetrain: Drivetrain } {
	const heard = (key: string): Heard | undefined => {
		const value = recentNum(read(state, key, now));
		return value === undefined ? undefined : { at: state!.signals[key].ts, value };
	};
	// The speed has no sign.
	const way = liveText(read(state, 'gear', now)) === 'R' ? -1 : 1;
	const kmh = heard('speed_kmh');
	const speed = kmh && { at: kmh.at, value: way * kmh.value };
	const engine = heard('rpm');
	const generator = heard('mg1_rpm');
	const motor = heard('mg2_rpm');

	const next: Memory = { ...memory, seen: { ...memory.seen }, kw: { ...memory.kw } };
	const fresh = (key: string, one: Heard | undefined): one is Heard => {
		if (!one || next.seen[key] === one.at) return false;
		next.seen[key] = one.at;
		return true;
	};
	const remember = (list: Heard[], one: Heard) =>
		[...list, one].filter(({ at }) => one.at - at < 3 * apart).slice(-12);
	if (fresh('speed', speed)) next.speed = remember(next.speed, speed);
	if (fresh('engine', engine)) next.engine = remember(next.engine, engine);
	if (fresh('generator', generator))
		next.unchecked = [...next.unchecked, { of: 'generator', ...generator }];
	if (fresh('motor', motor)) next.unchecked = [...next.unchecked, { of: 'motor', ...motor }];
	next.unchecked = next.unchecked.filter((one) => {
		const verdict = now - one.at > 2 * apart ? undefined : fits(next, one);
		if (verdict === 'later') return true;
		if (verdict !== undefined)
			next.strikes = { ...next.strikes, [one.of]: verdict ? 0 : next.strikes[one.of] + 1 };
		return false;
	});

	const drivetrain = speeds({ speed, engine, generator, motor }, now);
	const { rpms } = drivetrain;
	/** Right when the torque comes, since the speed is another one by the time of the next. */
	const power = (who: Machine, key: string, one: Heard | undefined, rpm: number | undefined) => {
		if (rpm !== undefined && fresh(key, one))
			next.kw[who] = { at: one.at, value: (one.value * rpm * Math.PI) / 30_000 };
	};
	const torques = {
		generator: heard('mg1_nm'),
		motor: heard('mg2_nm'),
		engine: heard('engine_nm')
	};
	power('motor', 'motorNm', torques.motor, rpms.motor);
	power('engine', 'engineNm', torques.engine, rpms.engine);
	const holds = torques.generator;
	if (holds && next.seen.generatorNm !== holds.at) {
		const own = next.kw.engine;
		// It holds the engine's torque, so while the car's own word about the engine is missing, this is one.
		if (rpms.engine !== undefined && rpms.engine >= runs && (!own || holds.at - own.at > 2500))
			next.kw.engine = {
				at: holds.at,
				value: ((-holds.value / sunShare) * rpms.engine * Math.PI) / 30_000
			};
	}
	power('generator', 'generatorNm', holds, rpms.generator);

	const kw = Object.fromEntries(
		Object.entries(next.kw)
			.filter(([, one]) => now - one.at <= torqueFor)
			.map(([who, one]) => [who, one.value])
	) as Drivetrain['kw'];
	const { engine: turns } = drivetrain.shown;
	const burns = !turns
		? undefined
		: turns.rpm < runs
			? false
			: kw.engine === undefined
				? undefined
				: kw.engine > 0;
	const doubtful = Math.max(next.strikes.generator, next.strikes.motor) >= most;
	const known = drivetrain.shown.engine && drivetrain.shown.ring !== undefined;
	return {
		memory: next,
		drivetrain: {
			...drivetrain.shown,
			state: doubtful ? 'doubtful' : known ? 'live' : 'waiting',
			kw,
			burns,
			missing: [
				...(drivetrain.shown.ring === undefined ? (['speed'] as const) : []),
				...(drivetrain.shown.engine ? [] : (['engine'] as const))
			]
		}
	};
}

/** The three speeds, each from the newest that says something about it. */
function speeds(
	{ speed, engine, generator, motor }: Record<'speed' | Machine, Heard | undefined>,
	now: number
) {
	// Both tell how fast the wheels turn, and the newer one is right.
	const byMotor = motor && (!speed || motor.at > speed.at);
	const wheels = byMotor
		? { at: motor.at, value: motor.value / reduction }
		: speed && { at: speed.at, value: speed.value * ringPerKmh };
	const ring = wheels?.value;
	const byGears =
		!engine && generator && ring !== undefined
			? { at: generator.at, value: Math.max(0, engineOf(generator.value, ring)) }
			: undefined;
	const crank = engine ?? byGears;
	const shown: Pick<Drivetrain, Machine | 'ring'> = {};
	if (crank) shown.engine = { rpm: crank.value, source: engine ? 'car' : 'gears' };
	if (ring !== undefined) {
		shown.ring = ring;
		shown.motor = { rpm: ring * reduction, source: byMotor ? 'car' : 'gears' };
	}
	// Always by the gears, or the picture's teeth wouldn't mesh.
	if (crank && ring !== undefined)
		shown.generator = {
			rpm: generatorOf(crank.value, ring),
			source: generator && now - generator.at < 1500 ? 'car' : 'gears'
		};
	const { generator: sun, motor: big, engine: turns } = shown;
	return { shown, rpms: { engine: turns?.rpm, generator: sun?.rpm, motor: big?.rpm } };
}
