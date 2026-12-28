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
	battery_12v: 'slow',
	hv_block_min_v: 'medium',
	hv_block_max_v: 'medium',
	outside_c: 'slow',
	fuel_pct: 'slow',
	engine_load_pct: 'medium',
	odometer_km: 'once',
	hv_block_count: 'medium',
	since_codes_cleared_km: 'slow',
	mil: 'slow',
	fault_count: 'slow'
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
		app: { version: '0.4.0', built: '2026-12-28' },
		settings: { keepScreenOn: true, learnDoors: true },
		autoStart: 'on',
		...rest
	};
}

/** What the real car answers today, parked and ready. */
const real: Values = {
	speed_kmh: 0,
	rpm: 0,
	coolant_c: 73,
	outside_c: 4,
	battery_12v: 14.65,
	odometer_km: 380_123,
	hv_soc_pct: 45,
	hv_current_a: 2.1,
	hv_block_min_v: 25.57,
	hv_block_max_v: 25.77,
	hv_block_count: 8,
	since_codes_cleared_km: 1840,
	mil: 'off',
	fault_count: 0
};
/** The same with everything the contract knows, as if we'd found it all. */
const ready: Values = { ...real, gear: 'P', fuel_pct: 64 };
const kmOnly: Values = { odometer_km: 380_123 };
/** Not verified on the car yet, so the app doesn't ask for them on the road. */
const parkedOnly = ['hv_current_a', 'hv_block_min_v', 'hv_block_max_v', 'hv_block_count'];
const without = (values: Values, keys: string[]): Values =>
	Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));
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
	'adapter-only': (_, now) => make(now, 'adapter-only', ready, { age: 26 * minute }),
	stopped: (_, now) => make(now, 'stopped', ready, { age: 2 * hour }),
	/** After an app start away from the car, the total km is all it remembers. */
	'away-connecting': (_, now) =>
		make(now, 'connecting', kmOnly, {
			age: 14 * hour,
			detail: 'The adapter didn’t answer. It’s probably out of range.'
		}),
	'away-stopped': (_, now) =>
		make(now, 'stopped', kmOnly, { age: 3 * 24 * hour, detail: 'The car isn’t nearby.' }),
	'real-parked': (t, now) => make(now, 'live', real, { trip: trip(now, t, 23) }),
	'real-driving': (t, now) =>
		make(now, 'live', without({ ...real, ...city(t) }, ['gear', ...parkedOnly]), {
			trip: trip(now, t, 6)
		}),
	/** Everything the settings screen can complain about. */
	'settings-trouble': (_, now) =>
		make(now, 'stopped', kmOnly, {
			age: 14 * hour,
			detail: 'The car isn’t nearby.',
			autoStart: 'no-permission',
			learningPaused: true,
			upload: {
				pending: 148_210,
				lastSuccess: now - 9 * 24 * hour,
				error: 'I can’t reach the NAS. I’ll keep trying.'
			}
		}),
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
