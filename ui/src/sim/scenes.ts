import type { CarState, Phase, Signal, Tier, TripSummary } from '../bridge';
import { openings } from '../logic/doors';
import { tires } from '../logic/places';
import { releases } from '../logic/notes';
import { littleDrive } from './drive';
import { counted, summedUp, withFuel } from './fuel';
import { liveScenes } from './living';
import { withShafts } from './shafts';

type Values = Record<string, number | string>;

const tiers: Record<string, Tier> = {
	speed_kmh: 'fast',
	rpm: 'fast',
	gear: 'quick',
	hv_current_a: 'fast',
	hv_soc_pct: 'medium',
	coolant_c: 'medium',
	fuel_trim_long_pct: 'medium',
	battery_12v: 'slow',
	hv_block_min_v: 'slow',
	hv_block_max_v: 'slow',
	outside_c: 'slow',
	fuel_pct: 'slow',
	engine_load_pct: 'medium',
	odometer_km: 'once',
	hv_block_count: 'slow',
	battery_12v_c: 'once',
	...Object.fromEntries(
		[1, 2, 3, 4, 5, 6, 7, 8].flatMap((block): [string, Tier][] => [
			[`hv_block_${block}_v`, 'medium'],
			[`hv_block_${block}_mohm`, 'once']
		])
	),
	since_codes_cleared_km: 'slow',
	mil: 'slow',
	fault_count: 'slow',
	fault_codes: 'slow',
	hv_battery_c: 'slow',
	inverter_c: 'slow',
	mg1_c: 'slow',
	mg2_c: 'slow',
	mg1_rpm: 'medium',
	mg2_rpm: 'medium',
	mg1_nm: 'medium',
	mg2_nm: 'medium',
	engine_nm: 'medium',
	cabin_c: 'slow',
	lights: 'slow',
	belt_driver: 'slow',
	belt_passenger: 'slow',
	tire_fl_bar: 'slow',
	tire_fr_bar: 'slow',
	tire_rl_bar: 'slow',
	tire_rr_bar: 'slow',
	window_fl_pct: 'medium',
	window_fr_pct: 'medium',
	window_rl_pct: 'medium',
	window_rr_pct: 'medium',
	set_c: 'slow',
	seat_heat_fl_c: 'slow',
	seat_heat_fr_c: 'slow',
	ac_fan_level: 'slow',
	ac_w: 'slow',
	parking_brake: 'medium',
	turn: 'fast',
	lead_m: 'fast',
	speed_limit_kmh: 'slow',
	speed_limit_extra_kmh: 'slow',
	speed_limit_extra: 'slow',
	road_sign: 'slow',
	drive_mode: 'medium',
	ev_mode: 'medium'
};
const minute = 60_000;
const hour = 60 * minute;

/** `t` is seconds into the scene, `now` the clock. `age` is how old the values are, in milliseconds. */
function make(
	now: number,
	phase: Phase,
	values: Values = {},
	more: Partial<CarState> & { age?: number; detail?: string; reconnecting?: true } = {}
): CarState {
	const { age = 0, detail, reconnecting, ...rest } = more;
	const signals = Object.fromEntries(
		Object.entries(phase === 'live' ? withShafts(values) : values).map(
			([key, value]): [string, Signal] => [
				key,
				{
					...(typeof value === 'number' ? { num: value } : { text: value }),
					ts: now - age,
					tier: tiers[key] ?? 'fast'
				}
			]
		)
	);
	return {
		now,
		link: { phase, since: now - 5000, detail, reconnecting },
		signals,
		upload: { pending: 0, lastSuccess: now - 4 * minute },
		app: { version: releases[0].version, built: '2026-12-28' },
		settings: { keepScreenOn: true, learnDoors: true, iconDot: true, adapterName: 'VLINK' },
		canShowDot: true,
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
	odometer_km: 123_123,
	hv_soc_pct: 45,
	hv_current_a: 2.1,
	hv_block_min_v: 25.57,
	hv_block_max_v: 25.77,
	hv_block_count: 8,
	since_codes_cleared_km: 1840,
	mil: 'off',
	fault_count: 0
};
/** Made up. Block 6 is a bit lower. */
const liveBlocks: Values = {
	...Object.fromEntries(
		[25.672, 25.665, 25.669, 25.672, 25.665, 25.652, 25.675, 25.676].flatMap((volts, i) => [
			[`hv_block_${i + 1}_v`, volts],
			[`hv_block_${i + 1}_mohm`, 17 + (i === 2 ? 3 : i % 2)]
		])
	),
	hv_block_min_v: 25.652,
	hv_block_max_v: 25.676,
	battery_12v_c: 7
};
/** The same with everything the contract knows, as if we'd found it all. */
const ready: Values = { ...real, gear: 'P', fuel_pct: 64 };
const kmOnly: Values = { odometer_km: 123_123 };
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
	startKm: 123_123 - km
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
/** The car as docs/specs/living-car.md sees it, parked with everything shut. */
const living: Values = {
	...everything,
	...closed,
	window_fl_pct: 0,
	window_fr_pct: 0,
	window_rl_pct: 0,
	window_rr_pct: 0,
	locks: 'locked',
	lights: 'off',
	fog_front: 'off',
	fog_rear: 'off',
	brake_lights: 'off',
	cabin_light: 'off',
	turn: 'off',
	seat_passenger: 'empty',
	belt_passenger: 'off',
	belt_driver: 'off',
	belt_2l: 'off',
	belt_2c: 'off',
	belt_2r: 'off',
	belt_3l: 'off',
	belt_3r: 'off',
	set_c: 21.5,
	seat_heat_fl_c: 31,
	seat_heat_fr_c: 12,
	ac_fan_level: 3,
	ac_w: 540
};
const onTheRoad: Values = {
	...living,
	...energies.electric,
	gear: 'D',
	lights: 'low',
	belt_driver: 'on',
	parking_brake: 'off'
};
const wobble = (t: number, values: Values): Values =>
	Object.fromEntries(
		Object.entries(values).map(([key, value], i) => [
			key,
			typeof value === 'number' ? value * (1 + 0.03 * Math.sin(t / 2 + i)) : value
		])
	);

/** Two weeks of driving, the same every time. Newest first, and the first one runs when the scene does. */
export function simTrips(now: number, running: boolean, name = ''): TripSummary[] {
	const fuelled = (name.startsWith('fuel-') || name === 'drive') && name !== 'fuel-new';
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
	// Enough of the same kind to have a usual.
	if (fuelled)
		for (let i = 0; i < 24; i++)
			past.push([314 + i * 23, 12 + (i % 5) * 3, 5 + (i % 6), 0.42 + ((i * 7) % 5) * 0.06]);
	let endKm = 123_123 - 6;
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
	const all = fuelled ? withFuel(trips) : trips;
	if (!running) return all;
	const state = scenes[name]?.(0, now);
	return [
		summedUp(
			{
				id: 'sim',
				startedAt: now - 12 * minute,
				startKm: 123_117,
				endKm: 123_123,
				maxKmh: 58,
				movingMs: 9 * minute,
				electricMs: 6 * minute,
				socStart: 51,
				socEnd: 45
			},
			state?.fuel,
			state?.fuel
				? {}
				: { outsideC: undefined, coolantStartC: undefined, warmKm: undefined, regenKwh: undefined }
		),
		...all
	];
}

export type SceneMaker = (t: number, now: number) => CarState | null;

const cruise: Values = {
	...living,
	gear: 'D',
	lights: 'low',
	belt_driver: 'on',
	speed_kmh: 64,
	rpm: 1720,
	hv_current_a: 1.1,
	speed_limit_kmh: 70
};
/** Rolls up to a red light, and stands there from twelve seconds before the scene on. */
const toTheLight = (more: Values) => (t: number) => ({
	...cruise,
	...(t < -20
		? { speed_kmh: 52, rpm: 1650 }
		: t < -12
			? { speed_kmh: Math.round((-12 - t) * 6), rpm: 0, hv_current_a: -52 }
			: { speed_kmh: 0, rpm: 0, hv_current_a: 2.4, brake_lights: 'on', ...more })
});
/** On the road, with a counter: `km` and `liters` are what's behind it. */
const fuelled =
	(
		values: (t: number) => Values,
		km: number,
		liters: number,
		{ checked = true, tank = true } = {}
	): SceneMaker =>
	(t, now) => {
		const fuel = counted(values, t, now, { km, liters }, checked);
		if (!tank) delete fuel.tank;
		return make(now, 'live', values(t), { trip: trip(now, t, Math.floor(fuel.trip!.km)), fuel });
	};
const home: Values = { ...living, belt_driver: 'off', drive_mode: 'eco' };
const fuelScenes: Record<string, SceneMaker> = {
	road: fuelled(() => ({ ...cruise, drive_mode: 'eco' }), 5.6, 0.36),
	/** The last stretch was better than the average. */
	battery: fuelled(
		() => ({
			...cruise,
			speed_kmh: 38,
			rpm: 0,
			hv_current_a: 41,
			drive_mode: 'eco',
			ev_mode: 1,
			speed_limit_kmh: 40
		}),
		5.9,
		0.37
	),
	heavy: fuelled(
		() => ({ ...cruise, speed_kmh: 87, rpm: 3300, hv_current_a: 72, drive_mode: 'power' }),
		6.1,
		0.44,
		{ checked: false }
	),
	light: fuelled(toTheLight({ drive_mode: 'eco' }), 6.3, 0.37),
	'light-engine': fuelled(
		toTheLight({ rpm: 1290, hv_current_a: -17, drive_mode: 'eco' }),
		6.3,
		0.4,
		{ checked: false }
	),
	'light-fault': fuelled(toTheLight({ mil: 'on', fault_count: 2, drive_mode: 'eco' }), 6.3, 0.4),
	queue: fuelled(() => ({ ...cruise, speed_kmh: 9, rpm: 1290, hv_current_a: -9 }), 7.2, 0.45),
	start: fuelled(() => ({ ...cruise, speed_kmh: 29, rpm: 1500 }), 0.2, 0.03),
	/** No trips to compare with yet. */
	new: fuelled(() => ({ ...cruise, drive_mode: 'eco' }), 2.1, 0.22, {
		checked: false,
		tank: false
	}),
	/** All that can be on Drive at once. */
	crowded: fuelled(
		() => ({
			...cruise,
			speed_kmh: 118,
			rpm: 2500,
			hv_current_a: 26,
			drive_mode: 'power',
			ev_mode: 1,
			lights: 'high',
			fog_front: 'on',
			fog_rear: 'on',
			turn: 'hazard',
			parking_brake: 'on',
			speed_limit_kmh: 110,
			speed_limit_extra_kmh: 80,
			speed_limit_extra: 'rain',
			road_sign: 'no overtaking',
			seat_passenger: 'occupied',
			mil: 'on',
			fault_count: 2,
			lane_left: 'solid',
			lane_right: 'solid',
			lead_m: 35
		}),
		5.4,
		0.37
	),
	/** The counter went quiet. */
	stale: (t, now) => {
		const state = fuelled(() => ({ ...cruise, drive_mode: 'eco' }), 5.6, 0.36)(t, now)!;
		if (t > -20)
			state.fuel!.trip = counted(() => cruise, -20, now + (-20 - t) * 1000, {
				km: 5.6,
				liters: 0.36
			}).trip;
		return state;
	},
	parked: (t, now) => {
		const fuel = counted(() => home, t, now, { km: 6.2, liters: 0.36 });
		return make(now, 'live', home, { trip: trip(now, t, 6), fuel });
	},
	away: (t, now) => {
		const { tank, checked } = counted(() => home, t, now, { km: 6.2, liters: 0.36 }, false);
		return make(now, 'stopped', ready, {
			...away,
			age: 3 * hour,
			parked: square(now - 3 * hour),
			fuel: { tank, checked }
		});
	}
};

export const scenes: Record<string, SceneMaker> = {
	starting: () => null,
	'no-permission': (_, now) => make(now, 'no-permission', {}, { upload: { pending: 0 } }),
	'bluetooth-off': (_, now) =>
		make(now, 'bluetooth-off', ready, { age: 14 * hour, parked: square(now - 14 * hour) }),
	'not-paired': (_, now) => make(now, 'not-paired', {}, { upload: { pending: 0 } }),
	connecting: (_, now) => make(now, 'connecting', ready, { age: 14 * hour }),
	'adapter-only': (_, now) =>
		make(now, 'adapter-only', ready, { age: 5 * minute, parked: square(now - 5 * minute, 9) }),
	/** In READY, with the adapter stuck: the voltage gives it away. */
	'car-silent': (_, now) =>
		make(now, 'car-silent', ready, { age: 5 * minute, parked: square(now - 5 * minute, 9) }),
	/** Right after a tap on Reconnect. */
	reconnecting: (_, now) =>
		make(now, 'connecting', ready, {
			age: 5 * minute,
			detail: 'Found the adapter, asking the car.',
			reconnecting: true,
			parked: square(now - 5 * minute, 9)
		}),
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
			{ trip: { id: 'sim', startedAt: now - t * 1000, startKm: 123_123 } }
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
	/** The generator claims a speed that the gears can't have. */
	'energy-doubtful': (t, now) => {
		const state = make(now, 'live', { ...real, ...energies.engine }, { trip: trip(now, t, 6) });
		state.signals.mg1_rpm.num! += 4000;
		return state;
	},
	/** Nobody has heard the engine's speed for a while. */
	'energy-waiting': (t, now) => {
		const state = make(now, 'live', { ...real, ...energies.engine }, { trip: trip(now, t, 6) });
		state.signals.rpm.ts -= 9000;
		state.signals.mg1_rpm.ts -= 9000;
		return state;
	},
	'energy-stale': (t, now) => {
		const state = make(now, 'live', { ...real, ...energies.electric }, { trip: trip(now, t, 6) });
		state.signals.hv_current_a.ts -= 20_000;
		return state;
	},
	everything: (t, now) =>
		make(now, 'live', { ...everything, ...closed }, { trip: trip(now, t, 23) }),
	'living-parked': (t, now) => make(now, 'live', living, { trip: trip(now, t, 23) }),
	/** Something of everything is open, and the family sits inside. */
	'living-open': (t, now) =>
		make(
			now,
			'live',
			{
				...living,
				locks: 'unlocked',
				door_rl: 'open',
				window_fr_pct: 50,
				window_fl_pct: 25,
				cabin_light: 'on',
				seat_passenger: 'occupied',
				belt_driver: 'on',
				belt_2l: 'on',
				belt_2r: 'on'
			},
			{ trip: trip(now, t, 23) }
		),
	'living-window': (t, now) =>
		make(now, 'live', { ...living, window_fr_pct: 50 }, { trip: trip(now, t, 23) }),
	/** The tires last answered a while ago. */
	'living-old-tires': (t, now) => {
		const state = make(now, 'live', living, { trip: trip(now, t, 23) });
		for (const { key } of tires) state.signals[key].ts -= 40 * minute;
		return state;
	},
	'road-left': (t, now) =>
		make(now, 'live', { ...onTheRoad, turn: 'left' }, { trip: trip(now, t, 6) }),
	/** Every lamp there is, at once. */
	'road-lamps': (t, now) =>
		make(
			now,
			'live',
			{
				...onTheRoad,
				speed_kmh: 112,
				lights: 'high',
				fog_front: 'on',
				fog_rear: 'on',
				turn: 'hazard',
				parking_brake: 'on'
			},
			{ trip: trip(now, t, 6) }
		),
	'road-belt': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, seat_passenger: 'occupied', turn: 'right' },
			{ trip: trip(now, t, 6) }
		),
	'sign-limit': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, speed_kmh: 48, speed_limit_kmh: 50, road_sign: 'none' },
			{ trip: trip(now, t, 6) }
		),
	/** A bit too fast, then slower again. */
	'sign-over': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, speed_kmh: t % 16 < 8 ? 58 : 51, speed_limit_kmh: 50 },
			{ trip: trip(now, t, 6) }
		),
	/** The most there can be, next to the widest speed. */
	'sign-all': (t, now) =>
		make(
			now,
			'live',
			{
				...onTheRoad,
				speed_kmh: 118,
				speed_limit_kmh: 110,
				speed_limit_extra_kmh: 80,
				speed_limit_extra: 'rain',
				road_sign: 'no overtaking',
				turn: 'left'
			},
			{ trip: trip(now, t, 41) }
		),
	'sign-no-overtaking': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, speed_kmh: 64, road_sign: 'no overtaking' },
			{ trip: trip(now, t, 6) }
		),
	/** Slow enough for the close view, with a sign. */
	'road-close': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, speed_kmh: 18, speed_limit_kmh: 30 },
			{ trip: trip(now, t, 6) }
		),
	/** The road view with all that can be on it, next to the widest speed. */
	'road-full': (t, now) =>
		make(
			now,
			'live',
			{
				...onTheRoad,
				speed_kmh: 118,
				speed_limit_kmh: 110,
				speed_limit_extra_kmh: 80,
				speed_limit_extra: 'rain',
				road_sign: 'no overtaking',
				seat_passenger: 'occupied',
				turn: 'left',
				lane_left: 'solid',
				lane_right: 'solid',
				lead_m: 35
			},
			{ trip: trip(now, t, 6) }
		),
	/** A belt and two more warnings, next to the widest speed: the tightest that Drive gets on its side. */
	'road-warnings': (t, now) =>
		make(
			now,
			'live',
			{
				...onTheRoad,
				...energies['engine-charging'],
				speed_kmh: 118,
				speed_limit_kmh: 110,
				speed_limit_extra_kmh: 80,
				speed_limit_extra: 'rain',
				road_sign: 'no overtaking',
				seat_passenger: 'occupied',
				door_rl: 'open',
				parking_brake: 'on'
			},
			{ trip: trip(now, t, 6) }
		),
	'road-belts': (t, now) =>
		make(
			now,
			'live',
			{ ...onTheRoad, belt_driver: 'off', seat_passenger: 'occupied', gear: 'R', speed_kmh: 0 },
			{ trip: trip(now, t, 6) }
		),
	'parked-live': (t, now) => make(now, 'live', { ...ready, ...closed }, { trip: trip(now, t, 23) }),
	/** A connected CRM. `crm.ts` says what's in it, by the scene's name. */
	...Object.fromEntries(
		['due', 'snoozed', 'asleep', 'fine', 'long', 'quiet', 'guides'].map(
			(name): [string, SceneMaker] => [
				`crm-${name}`,
				(t, now) => make(now, 'live', real, { trip: trip(now, t, 23) })
			]
		)
	),
	...Object.fromEntries(
		['old', 'empty'].map((name): [string, SceneMaker] => [
			`crm-${name}`,
			(_, now) =>
				make(now, 'stopped', real, { ...away, age: 3 * hour, parked: square(now - 3 * hour) })
		])
	),
	/** What the pages behind Service's battery and fault code rows show: `history.ts`, by the scene's name. */
	...Object.fromEntries(
		['year', 'month', 'one', 'offline', 'old', 'bare', 'constant', 'none', 'faults'].map(
			(name): [string, SceneMaker] => [
				`history-${name}`,
				(t, now) => {
					const values: Values = {
						...(name === 'none' || name === 'bare' ? kmOnly : real),
						...(name === 'none' ? {} : { fault_codes: '' })
					};
					return name === 'year'
						? make(now, 'live', { ...values, ...liveBlocks }, { trip: trip(now, t, 23) })
						: make(now, 'stopped', values, {
								...away,
								age: 9 * minute,
								parked: square(now - 9 * minute)
							});
				}
			]
		)
	),
	/** What Service's Health page shows: `health.ts`, by the scene's name. */
	...Object.fromEntries(
		['mixed', 'fine', 'early', 'offline', 'none'].map((name): [string, SceneMaker] => [
			`health-${name}`,
			(_, now) =>
				make(
					now,
					'stopped',
					{ ...(name === 'none' ? kmOnly : { ...real, fault_codes: '' }) },
					{ ...away, age: 9 * minute, parked: square(now - 9 * minute) }
				)
		])
	),
	/** Android doesn't allow the dot on the icon. */
	'crm-no-dot': (t, now) => make(now, 'live', real, { trip: trip(now, t, 23), canShowDot: false }),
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
				odometer_km: 123_123 + Math.floor(t / 32)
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
		Object.entries(liveScenes).map(([name, values]): [string, SceneMaker] => [
			`live-${name}`,
			(t, now) =>
				make(now, 'live', { ...ready, ...closed, ...values(t) }, { trip: trip(now, t, 6) })
		])
	),
	/** From one parking spot to the next, with everything Drive's picture can show. */
	drive: (t, now) => {
		const values = (at: number) => ({ ...ready, ...closed, ...littleDrive(Math.max(0, at)) });
		// It goes on after a short stop, so there's an average from the start.
		const fuel = counted(values, t, now, { km: 4.3, liters: 0.29 });
		const modes: Values = {
			drive_mode: t % 210 < 100 ? 'eco' : 'normal',
			ev_mode: t % 210 > 9 && t % 210 < 28 ? 1 : 0
		};
		const state = make(
			now,
			'live',
			{ ...values(t), ...modes },
			{ trip: trip(now, t, Math.floor(fuel.trip!.km)), fuel }
		);
		for (const key of ['hv_current_a', 'rpm']) state.signals[key].ts -= (t % 1) * 1000;
		return state;
	},
	/** The modes by themselves, without a fuel counter. */
	...Object.fromEntries(
		(
			[
				['normal', 'normal', 0],
				['eco', 'eco', 0],
				['power', 'power', 0],
				['ev', 'normal', 1],
				['eco-ev', 'eco', 1],
				['power-ev', 'power', 1]
			] as const
		).map(([name, drive_mode, ev_mode]): [string, SceneMaker] => [
			`mode-${name}`,
			(t, now) =>
				make(now, 'live', { ...onTheRoad, drive_mode, ev_mode }, { trip: trip(now, t, 6) })
		])
	),
	...Object.fromEntries(Object.entries(fuelScenes).map(([name, scene]) => [`fuel-${name}`, scene])),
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
