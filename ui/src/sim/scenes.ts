import type { CarState, Phase, Signal, Tier, TripSummary } from '../bridge';
import { openings } from '../logic/doors';
import { releases } from '../logic/notes';
import { living } from './living';

type Values = Record<string, number | string>;

const tiers: Record<string, Tier> = {
	speed_kmh: 'fast',
	rpm: 'fast',
	gear: 'fast',
	hv_current_a: 'fast',
	hv_soc_pct: 'medium',
	coolant_c: 'medium',
	fuel_trim_long_pct: 'medium',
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
	fault_count: 'slow',
	fault_codes: 'slow',
	hv_battery_c: 'slow',
	inverter_c: 'slow',
	mg1_c: 'slow',
	mg2_c: 'slow',
	cabin_c: 'slow',
	lights: 'slow',
	belt_driver: 'slow',
	belt_passenger: 'slow',
	tire_fl_bar: 'slow',
	tire_fr_bar: 'slow',
	tire_rl_bar: 'slow',
	tire_rr_bar: 'slow'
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
		app: { version: releases[0].version, built: '2026-12-28' },
		settings: { keepScreenOn: true, learnDoors: true },
		autoStart: 'on',
		location: 'on',
		...rest
	};
}

/** What the real car answers today, parked and ready. */
const real: Values = {
	speed_kmh: 0,
	rpm: 0,
	coolant_c: 73,
	fuel_trim_long_pct: 3.1,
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
/** What we may learn to read one day. */
const everything: Values = {
	...ready,
	cabin_c: 21,
	hv_battery_c: 24,
	inverter_c: 41,
	mg2_c: 52,
	mg1_c: 47,
	lights: 'low',
	belt_driver: 'on',
	belt_passenger: 'off',
	tire_fl_bar: 2.4,
	tire_fr_bar: 2.4,
	tire_rl_bar: 2.3,
	tire_rr_bar: 2.1,
	parking_brake: 'off'
};
/** Trafalgar Square, London: made up, like every place in this repo. */
const square = (at: number, radiusM = 12) => ({
	at,
	spot: { lat: 51.508, lon: -0.1281, radiusM }
});
const away = { detail: 'The car isn’t nearby.' };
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

/** One for each state of the energy view, held for as long as the scene runs. */
const energies: Record<string, Values> = {
	standing: { speed_kmh: 0, rpm: 0, hv_current_a: 2.1 },
	electric: { speed_kmh: 38, rpm: 0, hv_current_a: 44 },
	engine: { speed_kmh: 82, rpm: 1650, hv_current_a: 0.6 },
	'engine-charging': { speed_kmh: 64, rpm: 1900, hv_current_a: -34 },
	both: { speed_kmh: 96, rpm: 3400, hv_current_a: 88 },
	braking: { speed_kmh: 47, rpm: 0, hv_current_a: -78 },
	coasting: { speed_kmh: 55, rpm: 0, hv_current_a: 0.4 },
	'warming-up': { speed_kmh: 0, rpm: 1290, hv_current_a: 0.8 },
	'standing-charging': { speed_kmh: 0, rpm: 1290, hv_current_a: -18 }
};
const wobble = (t: number, values: Values): Values =>
	Object.fromEntries(
		Object.entries(values).map(([key, value], i) => [
			key,
			typeof value === 'number' ? value * (1 + 0.03 * Math.sin(t / 2 + i)) : value
		])
	);

/** Two weeks of driving, the same every time. Newest first, and the first one runs when the scene does. */
export function simTrips(now: number, running: boolean): TripSummary[] {
	const past: [hoursAgo: number, minutes: number, km: number, electric: number][] = [
		[3.2, 14, 6, 0.71],
		[5.5, 38, 31, 0.44],
		[26, 9, 3, 0.86],
		[27.5, 11, 0, 0.92],
		[50, 74, 92, 0.31],
		[74, 17, 9, 0.63],
		[122, 21, 12, 0.58],
		[170, 145, 211, 0.24],
		[218, 16, 8, 0.66],
		[290, 25, 14, 0.52]
	];
	let endKm = 380_123 - 6;
	const trips = past.map(([hours, minutes, km, electric], i): TripSummary => {
		const startedAt = now - hours * hour;
		const movingMs = minutes * minute * 0.82;
		const trip = {
			id: `past-${i}`,
			startedAt,
			endedAt: startedAt + minutes * minute,
			startKm: endKm - km,
			endKm,
			maxKmh: Math.min(118, 42 + km),
			movingMs,
			electricMs: movingMs * electric,
			socStart: 52 - i,
			socEnd: 47 + i
		};
		endKm -= km;
		return trip;
	});
	if (!running) return trips;
	return [
		{
			id: 'sim',
			startedAt: now - 12 * minute,
			startKm: 380_117,
			endKm: 380_123,
			maxKmh: 58,
			movingMs: 9 * minute,
			electricMs: 6 * minute,
			socStart: 51,
			socEnd: 45
		},
		...trips
	];
}

export type SceneMaker = (t: number, now: number) => CarState | null;

export const scenes: Record<string, SceneMaker> = {
	starting: () => null,
	'no-permission': (_, now) => make(now, 'no-permission', {}, { upload: { pending: 0 } }),
	'bluetooth-off': (_, now) =>
		make(now, 'bluetooth-off', ready, { age: 14 * hour, parked: square(now - 14 * hour) }),
	'not-paired': (_, now) => make(now, 'not-paired', {}, { upload: { pending: 0 } }),
	connecting: (_, now) => make(now, 'connecting', ready, { age: 14 * hour }),
	'adapter-only': (_, now) =>
		make(now, 'adapter-only', ready, { age: 5 * minute, parked: square(now - 5 * minute, 9) }),
	/** Where the car is, and how it was: the screen without the car. */
	parked: (_, now) =>
		make(now, 'stopped', ready, { ...away, age: 3 * hour, parked: square(now - 3 * hour) }),
	'parked-looking': (_, now) =>
		make(now, 'connecting', ready, {
			age: 3 * hour,
			detail: 'The adapter didn’t answer. It’s probably out of range.',
			parked: square(now - 3 * hour)
		}),
	/** The dev server has no tiles for a scene called this. */
	'parked-no-tiles': (_, now) =>
		make(now, 'stopped', ready, { ...away, age: 3 * hour, parked: square(now - 3 * hour) }),
	/** A garage without GPS. */
	'parked-rough': (_, now) =>
		make(now, 'stopped', real, { ...away, age: 3 * hour, parked: square(now - 3 * hour, 143) }),
	/** The location is allowed, and still nobody knows. */
	'parked-no-spot': (_, now) =>
		make(now, 'stopped', ready, { ...away, age: 3 * hour, parked: { at: now - 3 * hour } }),
	'parked-no-location': (_, now) =>
		make(now, 'stopped', ready, {
			...away,
			age: 3 * hour,
			parked: { at: now - 3 * hour },
			location: 'no-permission'
		}),
	/** Three weeks on, with codes from back then. */
	'parked-faults': (_, now) =>
		make(
			now,
			'stopped',
			{ ...ready, mil: 'on', fault_count: 1, fault_codes: 'P0A80' },
			{ ...away, age: 21 * 24 * hour, parked: square(now - 21 * 24 * hour) }
		),
	/** The link went on the road and never came back, so it isn't parked as far as anyone knows. */
	'lost-for-good': (_, now) => make(now, 'stopped', ready, { ...away, age: 2 * hour }),
	fresh: (_, now) =>
		make(now, 'stopped', {}, { ...away, upload: { pending: 0 }, location: 'no-permission' }),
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
		make(now, 'live', without({ ...real, ...city(t) }, ['gear']), {
			trip: trip(now, t, 6)
		}),
	/** Everything the settings screen can complain about. */
	'settings-trouble': (_, now) =>
		make(now, 'stopped', kmOnly, {
			age: 14 * hour,
			detail: 'The car isn’t nearby.',
			autoStart: 'no-permission',
			location: 'not-always',
			learningPaused: true,
			upload: {
				pending: 148_210,
				lastSuccess: now - 9 * 24 * hour,
				error: 'Can’t reach the NAS. The app keeps trying.'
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
	...Object.fromEntries(
		Object.entries(energies).map(([state, values]): [string, SceneMaker] => [
			`energy-${state}`,
			(t, now) => make(now, 'live', { ...real, ...wobble(t, values) }, { trip: trip(now, t, 6) })
		])
	),
	/** All of them, eight seconds each. */
	'energy-tour': (t, now) => {
		const all = Object.values(energies);
		const values = all[Math.floor(t / 8) % all.length];
		return make(now, 'live', { ...ready, ...wobble(t, values) }, { trip: trip(now, t, 6) });
	},
	/** The current sits right at the edge of resting. It must not flicker. */
	'energy-hovering': (t, now) =>
		make(
			now,
			'live',
			{ ...real, speed_kmh: 50, rpm: 1500, hv_current_a: 2 + 2.2 * Math.sin(Math.floor(t) * 1.7) },
			{ trip: trip(now, t, 6) }
		),
	'energy-stale': (t, now) => {
		const state = make(now, 'live', { ...real, ...energies.electric }, { trip: trip(now, t, 6) });
		state.signals.hv_current_a.ts -= 20_000;
		return state;
	},
	everything: (t, now) =>
		make(now, 'live', { ...everything, ...closed }, { trip: trip(now, t, 23) }),
	'parked-live': (t, now) => make(now, 'live', { ...ready, ...closed }, { trip: trip(now, t, 23) }),
	/** A connected CRM. `crm.ts` says what's in it, by the scene's name. */
	...Object.fromEntries(
		['due', 'fine', 'long', 'quiet'].map((name): [string, SceneMaker] => [
			`crm-${name}`,
			(t, now) => make(now, 'live', real, { trip: trip(now, t, 23) })
		])
	),
	...Object.fromEntries(
		['old', 'empty'].map((name): [string, SceneMaker] => [
			`crm-${name}`,
			(_, now) =>
				make(now, 'stopped', real, { ...away, age: 3 * hour, parked: square(now - 3 * hour) })
		])
	),
	'crm-driving': (t, now) => make(now, 'live', { ...real, ...city(t) }, { trip: trip(now, t, 6) }),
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
			{
				...ready,
				...city(t),
				mil: 'on',
				fault_count: 2,
				fault_codes: 'P0A80,P0401',
				coolant_c: 112,
				hv_block_max_v: 25.98
			},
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
	...Object.fromEntries(
		Object.entries(living).map(([name, values]): [string, SceneMaker] => [
			`live-${name}`,
			(t, now) =>
				make(now, 'live', { ...ready, ...closed, ...values(t) }, { trip: trip(now, t, 6) })
		])
	),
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
