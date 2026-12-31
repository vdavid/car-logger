/** Dev only: made-up drives for the Health page. All of it is invented, also what goes wrong. `health-<name>` picks what the phone has. */
import type { CarHealth } from '../bridge';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** The same every time, from -0.5 to 0.5. */
const noise = (seed: number) => {
	const value = Math.sin(seed * 91.7) * 24634.6345;
	return value - Math.floor(value) - 0.5;
};

interface Shape {
	drives: number;
	/** Where the coolant ends up. A thermostat that doesn't close keeps it low. */
	top: number;
	/** The EGR flow at first, and what it loses until now. */
	flow: [first: number, loss: number];
	/** Misfires on cylinder 3, on average. */
	misfires: number;
	problem?: string;
}
const healthy: Shape = { drives: 46, top: 88, flow: [19.5, 0.6], misfires: 0 };
const shapes: Record<string, Shape> = {
	mixed: { drives: 46, top: 72, flow: [16.2, 3.9], misfires: 21 },
	fine: healthy,
	early: { ...healthy, drives: 2 },
	offline: { ...healthy, drives: 12, problem: 'Can’t reach the NAS right now.' },
	none: { ...healthy, drives: 0 }
};

export function simHealth(scene: string, now: number): CarHealth {
	const name = scene.startsWith('health-') ? scene.slice(7) : 'fine';
	const { drives: count, top, flow, misfires, problem } = shapes[name] ?? shapes.fine;
	const drives = Array.from({ length: count }, (_, i) => {
		const age = count - 1 - i;
		const minutes = name === 'early' ? 9 : 14 + Math.round(Math.abs(noise(i)) * 50);
		const from = now - 40 * minute - minutes * minute - age * 1.7 * day;
		const to = from + minutes * minute;
		const outside = Math.round(4 + 6 * Math.sin(i / 9) + noise(i * 3) * 4);
		const start = outside + 6;
		const warmth = (at: number) =>
			Math.round(top - (top - start) * Math.exp(-at / 4.2) + noise(i * 50 + at) * 3);
		const points = Array.from({ length: minutes }, (_, at) => [at * 60, warmth(at)]);
		const kpa = Math.round((flow[0] - (flow[1] * i) / count + noise(i * 7) * 0.9) * 100) / 100;
		const at = from + 11 * minute;
		const result = (monitor: string, test: string, unit: string, value: number, more = {}) => ({
			ts: at,
			monitor,
			test,
			scale: '00',
			unit,
			value,
			passed: true,
			...more
		});
		const cylinder = (i: number) => (i === 2 ? misfires : 0);
		return {
			id: `health-${i}`,
			from,
			to,
			movingS: minutes * 52,
			engineS: minutes * 38,
			outside: { n: minutes, avg: outside },
			coolant: {
				n: minutes * 6,
				first: start,
				max: Math.max(...points.map(([, c]) => c)),
				steady: Math.round(top - (minutes < 15 ? 9 : 1) + noise(i * 11) * 3),
				to60: Math.round(260 + noise(i) * 90),
				laterS: Math.max(0, (minutes - 10) * 60),
				laterColdS: top < 80 ? Math.max(0, (minutes - 10) * 60) : 0,
				points
			},
			trim: { n: 9, short: Math.round(noise(i * 5) * 30) / 10, long: 2.3 },
			...(i % 2 && { lambda: { n: 4, avg: 1.0 + Math.round(noise(i) * 20) / 1000 } }),
			...(i % 3 === 0 && { idle: { n: 5, gs: 3.1 + Math.round(noise(i) * 9) / 10, rpm: 1050 } }),
			blocks: {
				rest: { n: 12, avg: 90 + Math.round(noise(i) * 30) },
				work: { n: 20, avg: 160 + Math.round(noise(i) * 60) },
				max: 290
			},
			milliohm: [15, 15, 16, 15, 15, 14, 15, 15],
			v12: { n: minutes, min: 14.1, max: 14.6, avg: 14.4, start: 13.9 },
			heat: {
				battery: 18 + i / 4,
				inverter: 34,
				mg1: 58,
				mg2: 49,
				inverterCoolant: 31,
				fan: 1,
				pump: [3, 0]
			},
			ready: {
				ts: at,
				done: ['misfire', 'fuel', 'components', 'oxygen-sensor', 'egr'],
				open: name === 'early' ? ['catalyst'] : []
			},
			cleared: [to, 240 + i * 14],
			warmUps: 12 + i,
			misfires: [0, 0, cylinder(2), 0],
			tests: [
				result('31', 'BD', 'kPa', kpa, { min: 1 }),
				result('21', 'A9', '', Math.round((0.262 + noise(i) * 0.012) * 1000) / 1000, { min: 0.21 }),
				result('01', '8E', 'V', 0.7, { min: 0.2, max: 18 }),
				result('01', '91', 'mA', 1.6, { min: 0.8, max: 2.3 }),
				result('02', '07', 'V', 0.12, { max: 0.21 }),
				result('02', '08', 'V', 0.81, { min: 0.55, max: 1 }),
				result('02', '8F', '', 0.4, { min: 0, max: 2 }),
				result('A1', '0C', '', misfires + Math.round(noise(i) * (misfires ? 9 : 0))),
				...['A2', 'A3', 'A4', 'A5'].flatMap((monitor, i) => [
					result(monitor, '0B', '', cylinder(i)),
					result(monitor, '0C', '', cylinder(i) + (cylinder(i) ? 4 : 0))
				])
			]
		};
	});
	return {
		...(name !== 'none' && { fetchedAt: now - (problem ? 3 * day : 2 * minute) }),
		...(problem && { problem }),
		...(name === 'none' && {
			problem: 'The NAS doesn’t offer the car’s health yet. It needs an update.'
		}),
		drives,
		tests: []
	};
}
