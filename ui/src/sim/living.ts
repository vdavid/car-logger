/** Scenes for what `logic/living.ts` reads: windows, lamps, people, belts, wipers. Named `live-…`. */
type Values = Record<string, number | string>;

const parked: Values = { gear: 'P', speed_kmh: 0 };
const rolling: Values = { gear: 'D', speed_kmh: 34, rpm: 0, hv_current_a: 22 };
const windows = (open: number): Values => ({
	window_fl_pct: open,
	window_fr_pct: open,
	window_rl_pct: open,
	window_rr_pct: open
});
const family: Values = {
	belt_driver: 'on',
	belt_passenger: 'on',
	seat_passenger: 'occupied',
	belt_2l: 'on',
	belt_2c: 'off',
	belt_2r: 'on',
	belt_3l: 'off',
	belt_3r: 'off'
};
const full: Values = { ...family, belt_2c: 'on', belt_3l: 'on', belt_3r: 'on' };

/** What each scene adds to a car that's ready. */
export const liveScenes: Record<string, (t: number) => Values> = {
	'windows-25': () => ({ ...parked, ...windows(25) }),
	'windows-50': () => ({ ...parked, ...windows(50) }),
	'windows-100': () => ({ ...parked, ...windows(100) }),
	/** Up and down in quarters, one after the other. */
	'windows-moving': (t) => ({
		...parked,
		...Object.fromEntries(
			['fl', 'fr', 'rl', 'rr'].map((corner, i) => [
				`window_${corner}_pct`,
				25 * Math.abs((Math.floor(t + i) % 8) - 4)
			])
		)
	}),
	/** What the car is known to tell, parked. */
	found: () => ({
		...parked,
		window_fl_pct: 34.6,
		window_fr_pct: 0.1,
		window_rl_pct: 0,
		window_rr_pct: 99.9,
		lights: 'low',
		fog_front: 'on',
		turn: 'left',
		door_fl: 'closed',
		door_fr: 'closed',
		locks: 'unlocked',
		locks_more: 'unlocked'
	}),
	'found-locked': () => ({
		...parked,
		...windows(0),
		lights: 'off',
		turn: 'off',
		door_fl: 'closed',
		door_fr: 'closed',
		locks: 'locked',
		locks_more: 'locked'
	}),
	'found-road': () => ({ ...rolling, lights: 'high', fog_front: 'off', turn: 'right' }),
	'window-in-door': () => ({ ...parked, ...windows(50), door_fl: 'open', door_rl: 'open' }),
	'lights-off': () => ({ ...parked, lights: 'off', brake_lights: 'off' }),
	'lights-position': () => ({ ...parked, lights: 'position' }),
	'lights-low': () => ({ ...parked, lights: 'low' }),
	'lights-high': () => ({ ...parked, lights: 'high' }),
	'lights-fog': () => ({ ...parked, lights: 'low', fog_front: 'on', fog_rear: 'on' }),
	brake: () => ({ ...parked, lights: 'off', brake_lights: 'on' }),
	'brake-low': () => ({ ...parked, lights: 'low', brake_lights: 'on' }),
	'turn-left': () => ({ ...parked, lights: 'position', turn: 'left' }),
	'turn-right': () => ({ ...parked, turn: 'right' }),
	hazard: () => ({ ...parked, turn: 'hazard' }),
	'gear-either': () => ({ gear: 'P/N', speed_kmh: 0 }),
	reverse: () => ({ gear: 'R', speed_kmh: 0, lights: 'low', steering_deg: -320 }),
	steering: () => ({ ...parked, steering_deg: 420 }),
	wipers: () => ({ ...parked, wiper_front: 'on', wiper_rear: 'on' }),
	/** On the road, seen from behind. */
	road: () => ({ ...rolling, ...family, lights: 'low' }),
	'road-brake': () => ({
		...rolling,
		lights: 'low',
		brake_lights: 'on',
		turn: 'left',
		hv_current_a: -60
	}),
	'road-high': () => ({ ...rolling, lights: 'high' }),
	/** Everyone buckled up, about to leave. */
	family: () => ({
		...parked,
		...family,
		cabin_c: 21,
		set_c: 21.5,
		seat_heat_fl_c: 31,
		seat_heat_fr_c: 12,
		ac_fan_level: 3
	}),
	'belts-family': () => ({ ...rolling, ...family }),
	'belts-full': () => ({ ...rolling, ...full }),
	/** Standing in P: missing, but nobody nags. */
	'belts-parked': () => ({ ...parked, ...family, belt_passenger: 'off' }),
	'belts-nagging': () => ({ ...rolling, ...family, belt_passenger: 'off' }),
	'cabin-light': () => ({ ...parked, ...family, cabin_light: 'on' }),
	/** A bit of everything, one after the other. */
	tour: (t) => {
		const steps: Values[] = [
			{ lights: 'position' },
			{ lights: 'low' },
			{ lights: 'high' },
			{ lights: 'low', turn: 'left' },
			{ lights: 'low', brake_lights: 'on' },
			{ lights: 'off', turn: 'hazard' },
			{ ...windows(100) },
			{ ...windows(25), wiper_front: 'on' }
		];
		return { ...parked, ...steps[Math.floor(t / 4) % steps.length] };
	}
};
