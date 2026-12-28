import type { CarState, Phase, Signal, Tier } from '../bridge';
import { openings } from '../logic/doors';

type Values = Record<string, number | string>;

const tiers: Record<string, Tier> = {
	speed_kmh: 'fast',
	rpm: 'fast',
	gear: 'fast',
	hv_current_a: 'fast',
	hv_soc_pct: 'medium',
	coolant_c: 'medium',
	battery_12v: 'medium',
	hv_block_min_v: 'medium',
	hv_block_max_v: 'medium',
	outside_c: 'slow',
	fuel_pct: 'slow',
	engine_load_pct: 'fast',
	odometer_km: 'once',
	mil: 'once',
	fault_count: 'once'
};
const minute = 60_000;
const hour = 60 * minute;

/** `t` is seconds into the scene, `now` the clock. `age` is how old the values are, in milliseconds. */
function make(
	now: number,
	phase: Phase,
	values: Values = {},
	more: Partial<CarState> & { age?: number; detail?: string } = {}
): CarState {
	const { age = 0, detail, ...rest } = more;
	const signals = Object.fromEntries(
		Object.entries(values).map(([key, value]): [string, Signal] => [
			key,
			{
				...(typeof value === 'number' ? { num: value } : { text: value }),
				ts: now - age,
				tier: tiers[key] ?? 'fast'
			}
		])
	);
	return {
		now,
		link: { phase, since: now - 5000, detail },
		signals,
		upload: { pending: 0, lastSuccess: now - 4 * minute },
		...rest
	};
}

const ready: Values = {
	speed_kmh: 0,
	rpm: 0,
	gear: 'P',
	coolant_c: 82,
	outside_c: -3,
	battery_12v: 14.2,
	odometer_km: 380_123,
	fuel_pct: 64,
	hv_soc_pct: 58,
	hv_current_a: 3.2,
	hv_block_min_v: 14.62,
	hv_block_max_v: 14.67,
	mil: 'off',
	fault_count: 0
};
const closed: Values = Object.fromEntries(openings.map(({ key }) => [key, 'closed']));
const trip = (now: number, t: number, km: number) => ({
	id: 'sim',
	startedAt: now - 12 * minute - t * 1000,
	startKm: 380_123 - km
});

/** One city block, over and over: pull away on the battery, engine joins, cruise, brake, red light. */
function city(t: number): Values {
	const at = t % 40;
	if (at < 6) return { speed_kmh: at * 5, rpm: 0, hv_current_a: 60 + at * 4, gear: 'D' };
	if (at < 12) return { speed_kmh: at * 4.2, rpm: 1850, hv_current_a: 45, gear: 'D' };
	if (at < 24) return { speed_kmh: 50, rpm: 0, hv_current_a: 28, gear: 'D' };
	if (at < 31) return { speed_kmh: 50 - (at - 24) * 7, rpm: 0, hv_current_a: -72, gear: 'D' };
	return { speed_kmh: 0, rpm: 0, hv_current_a: 4, gear: 'D' };
}

export type SceneMaker = (t: number, now: number) => CarState | null;

export const scenes: Record<string, SceneMaker> = {
	starting: () => null,
	'no-permission': (_, now) => make(now, 'no-permission', {}, { upload: { pending: 0 } }),
	'bluetooth-off': (_, now) => make(now, 'bluetooth-off', ready, { age: 14 * hour }),
	'not-paired': (_, now) => make(now, 'not-paired', {}, { upload: { pending: 0 } }),
	connecting: (_, now) => make(now, 'connecting', ready, { age: 14 * hour }),
	'adapter-only': (_, now) =>
		make(now, 'adapter-only', ready, { age: 26 * minute, detail: 'Next try in 10 seconds.' }),
	stopped: (_, now) => make(now, 'stopped', ready, { age: 2 * hour }),
	'cold-start': (t, now) =>
		make(
			now,
			'live',
			{
				...ready,
				rpm: t < 3 ? 0 : 1290,
				coolant_c: Math.min(60, -3 + t / 4),
				hv_current_a: t < 3 ? 6 : -18,
				hv_soc_pct: 47
			},
			{ trip: { id: 'sim', startedAt: now - t * 1000, startKm: 380_123 } }
		),
	parked: (t, now) => make(now, 'live', { ...ready, ...closed }, { trip: trip(now, t, 23) }),
	city: (t, now) => make(now, 'live', { ...ready, ...city(t) }, { trip: trip(now, t, 6) }),
	motorway: (t, now) =>
		make(
			now,
			'live',
			{
				...ready,
				...closed,
				gear: 'D',
				speed_kmh: 112 + 2 * Math.sin(t / 7),
				rpm: 2350 + 80 * Math.sin(t / 5),
				hv_current_a: 24 * Math.sin(t / 9),
				coolant_c: 88,
				odometer_km: 380_123 + Math.floor(t / 32)
			},
			{ trip: trip(now, t, 41) }
		),
	fault: (t, now) =>
		make(
			now,
			'live',
			{ ...ready, ...city(t), mil: 'on', fault_count: 2, coolant_c: 112 },
			{ trip: trip(now, t, 6) }
		),
	'link-lost': (t, now) =>
		// Drives for a second, then the adapter goes quiet.
		t < 1
			? make(now, 'live', { ...ready, ...city(14) }, { trip: trip(now, t, 6) })
			: make(
					now,
					'connecting',
					{ ...ready, ...city(14) },
					{ age: (t - 1) * 1000, trip: trip(now, t, 6) }
				),
	'stale-values': (t, now) => {
		const state = make(now, 'live', { ...ready, ...city(14) }, { trip: trip(now, t, 6) });
		state.signals.speed_kmh.ts -= 9000;
		state.signals.hv_soc_pct.ts -= 3 * minute;
		state.signals.coolant_c.ts -= 4 * minute;
		state.signals.odometer_km.ts -= 25 * minute;
		return state;
	},
	'offline-queue': (t, now) =>
		make(
			now,
			'live',
			{ ...ready, ...closed },
			{
				trip: trip(now, t, 23),
				upload: {
					pending: 148_210 + Math.floor(t * 4),
					lastSuccess: now - 9 * 24 * hour,
					error: 'The NAS can’t be reached.'
				}
			}
		),
	...Object.fromEntries(
		openings.map(({ key, node }): [string, SceneMaker] => [
			`open-${node}`,
			(t, now) =>
				make(
					now,
					'live',
					{ ...ready, ...closed, [key]: Math.floor(t / 4) % 2 ? 'closed' : 'open' },
					{ trip: trip(now, t, 23) }
				)
		])
	),
	'open-all': (_, now) =>
		make(now, 'live', {
			...ready,
			...Object.fromEntries(openings.map(({ key }) => [key, 'open']))
		})
};
