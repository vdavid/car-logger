import { describe, expect, it } from 'vitest';
import type { CarState } from '../bridge';
import {
	engineOf,
	generatorOf,
	motorPerKmh,
	nextDrivetrain,
	noMemory,
	ringPerKmh,
	type Drivetrain,
	type Memory
} from './drivetrain';

type Values = Record<string, number | string>;
/** Plays made-up readings, each at its second, and gives what's known at the end. */
function play(steps: [seconds: number, values: Values][], until?: number) {
	let memory: Memory = noMemory;
	let drivetrain!: Drivetrain;
	const signals: CarState['signals'] = {};
	const look = (now: number) => {
		const state = { now, link: { phase: 'live' }, signals: { ...signals } } as unknown as CarState;
		({ memory, drivetrain } = nextDrivetrain(memory, state, now));
	};
	for (const [seconds, values] of steps) {
		const ts = 1e6 + seconds * 1000;
		for (const [key, value] of Object.entries(values))
			signals[key] = {
				ts,
				tier: 'fast',
				...(typeof value === 'number' ? { num: value } : { text: value })
			} as CarState['signals'][string];
		look(ts);
	}
	if (until !== undefined) look(1e6 + until * 1000);
	return drivetrain;
}

describe('the gears', () => {
	it('stand still together, and turn backward to make up for a resting engine', () => {
		expect(generatorOf(0, 0)).toBe(0);
		expect(generatorOf(0, 1000)).toBeCloseTo(-2600);
		expect(generatorOf(1000, 1000)).toBeCloseTo(1000);
		expect(engineOf(generatorOf(1700, 900), 900)).toBeCloseTo(1700);
	});
	it('know how fast the wheels turn', () => {
		expect(ringPerKmh * 50).toBeCloseTo(1555, 0);
		expect(motorPerKmh * 100).toBeCloseTo(8200, -2);
	});
});

describe('the speeds', () => {
	it('fill in the generator and the motor from speed and engine alone', () => {
		const it = play([[0, { speed_kmh: 40, rpm: 1500 }]]);
		expect(it.state).toBe('live');
		expect(it.motor!.rpm).toBeCloseTo(40 * motorPerKmh);
		expect(it.motor!.source).toBe('gears');
		expect(it.generator!.rpm).toBeCloseTo(generatorOf(1500, 40 * ringPerKmh));
	});
	it('fill in the engine from the generator when its own word is missing', () => {
		const sun = generatorOf(1500, 40 * ringPerKmh);
		const it = play([[0, { speed_kmh: 40, mg1_rpm: sun }]]);
		expect(it.engine!.rpm).toBeCloseTo(1500);
		expect(it.engine!.source).toBe('gears');
	});
	it('take the wheels from the motor when that one is newer', () => {
		const it = play([
			[0, { speed_kmh: 40, rpm: 0 }],
			[1, { mg2_rpm: 45 * motorPerKmh }]
		]);
		expect(it.ring).toBeCloseTo(45 * ringPerKmh);
		expect(it.motor!.source).toBe('car');
	});
	it('turn backward in R, where the speed alone has no direction', () => {
		expect(play([[0, { gear: 'R', speed_kmh: 5, rpm: 0 }]]).ring).toBeLessThan(0);
	});
	it('wait when one of the two is missing, or got too old', () => {
		expect(play([[0, { speed_kmh: 40 }]]).state).toBe('waiting');
		expect(play([[0, { speed_kmh: 40, rpm: 1500 }]], 4).state).toBe('live');
		expect(play([[0, { speed_kmh: 40, rpm: 1500 }]], 6).state).toBe('waiting');
	});
	it('say what they wait for', () => {
		expect(play([[0, { speed_kmh: 40 }]]).missing).toEqual(['engine']);
		expect(play([[0, { rpm: 1500 }]]).missing).toEqual(['speed']);
		expect(play([[0, { speed_kmh: 40, rpm: 1500 }]], 6).missing).toEqual(['speed', 'engine']);
		expect(play([[0, { speed_kmh: 40, rpm: 1500 }]]).missing).toEqual([]);
	});
});

describe('contradictions', () => {
	const steady = (sun: number, count: number): [number, Values][] =>
		Array.from({ length: count }, (_, k): [number, Values][] => [
			[k * 3, { speed_kmh: 50, rpm: 1500 }],
			[k * 3 + 1, { mg1_rpm: sun }]
		]).flat();
	const right = generatorOf(1500, 50 * ringPerKmh);

	it('believe readings that fit', () => {
		expect(play([...steady(right, 6), [18, { speed_kmh: 50, rpm: 1500 }]]).state).toBe('live');
	});
	it('forgive one odd reading, and none after the third', () => {
		expect(play([...steady(right + 3000, 2), [6, { speed_kmh: 50, rpm: 1500 }]]).state).toBe(
			'live'
		);
		expect(play([...steady(right + 3000, 4), [12, { speed_kmh: 50, rpm: 1500 }]]).state).toBe(
			'doubtful'
		);
	});
	it('believe again once one fits', () => {
		const later = steady(right, 2).map(([at, values]): [number, Values] => [at + 12, values]);
		const all = [...steady(right + 3000, 4), ...later];
		expect(play([...all, [18, { speed_kmh: 50, rpm: 1500 }]]).state).toBe('live');
	});
	it('stay suspicious of one motor while the other one fits', () => {
		const it = [0, 1, 2, 3, 4].map((k): [number, Values] => [
			k * 3,
			{ speed_kmh: 50, rpm: 1500, mg1_rpm: right + 3000, mg2_rpm: 50 * motorPerKmh }
		]);
		expect(play(it).state).toBe('doubtful');
	});
	it('allow for what changed between two readings', () => {
		// The engine starts in between, so its speed was anything from 0 to 1,800.
		const it = [0, 1, 2, 3].flatMap((k): [number, Values][] => [
			[k * 6, { speed_kmh: 30, rpm: 0 }],
			[k * 6 + 1, { mg1_rpm: generatorOf(900, 31 * ringPerKmh) }],
			[k * 6 + 2, { speed_kmh: 32, rpm: 1800 }]
		]);
		expect(play(it).state).toBe('live');
	});
	it('compare nothing across a hole in the readings', () => {
		const it = [0, 1, 2, 3].flatMap((k): [number, Values][] => [
			[k * 20, { speed_kmh: 50, rpm: 1500 }],
			[k * 20 + 9, { mg1_rpm: 9000 }]
		]);
		expect(play([...it, [80, { speed_kmh: 50, rpm: 1500 }]]).state).toBe('live');
	});
});

describe('the power', () => {
	it('is torque times speed: the motor pushes, and the generator makes electricity', () => {
		const it = play([[0, { speed_kmh: 40, rpm: 2000, mg2_nm: 50, mg1_nm: -25 }]]);
		expect(it.kw.motor).toBeCloseTo((50 * 40 * motorPerKmh * Math.PI) / 30_000);
		expect(it.kw.generator).toBeLessThan(0);
	});
	it('of the engine comes from the generator until the car says it', () => {
		const from = play([[0, { speed_kmh: 40, rpm: 2000, mg1_nm: -25 }]]);
		// 90 Nm at 2,000 turns.
		expect(from.kw.engine).toBeCloseTo(18.85, 1);
		expect(from.burns).toBe(true);
		const own = play([[0, { speed_kmh: 40, rpm: 2000, mg1_nm: -25, engine_nm: 80 }]]);
		expect(own.kw.engine).toBeCloseTo(16.76, 1);
	});
	it('stays what it was at its own moment, and goes once it’s old', () => {
		const steps: [number, Values][] = [
			[0, { speed_kmh: 40, rpm: 0, mg2_nm: 50 }],
			[3, { speed_kmh: 60, rpm: 0 }]
		];
		const then = (50 * 40 * motorPerKmh * Math.PI) / 30_000;
		expect(play(steps).kw.motor).toBeCloseTo(then);
		expect(play([...steps, [8, { speed_kmh: 60, rpm: 0 }]]).kw.motor).toBeUndefined();
	});
	it('knows a dragged engine from a burning one, and says nothing when it can’t', () => {
		expect(play([[0, { speed_kmh: 60, rpm: 1300, engine_nm: -20 }]]).burns).toBe(false);
		expect(play([[0, { speed_kmh: 60, rpm: 1300 }]]).burns).toBeUndefined();
		expect(play([[0, { speed_kmh: 60, rpm: 0 }]]).burns).toBe(false);
	});
});
