import { expect, test } from 'vitest';
import type { CarState, Phase, Tier } from '../bridge';
import { livingCar } from './living';
import { nextMode, parked } from './mode';

const now = 1_800_000_000_000;
function car(
	values: Record<string, number | string>,
	{
		age = 0,
		phase = 'live' as Phase,
		tier = 'fast' as Tier,
		driving = undefined as boolean | undefined
	} = {}
) {
	const signals = Object.fromEntries(
		Object.entries(values).map(([key, value]) => [
			key,
			{ ...(typeof value === 'number' ? { num: value } : { text: value }), ts: now - age, tier }
		])
	);
	const state = { now, link: { phase, since: now }, signals } as unknown as CarState;
	return livingCar(state, now, driving ?? nextMode(parked, state, now).driving);
}
const nothing = {
	windows: {},
	lamps: {},
	turn: 'off',
	seats: {},
	wipers: { front: false, rear: false },
	steering: 0
};

test('a car that tells nothing shows nothing', () => {
	expect(car({})).toEqual(nothing);
	expect(livingCar(null, now, false)).toEqual(nothing);
});

test('old values and a lost link show nothing', () => {
	const all = {
		window_fl_pct: 50,
		lights: 'high',
		turn: 'left',
		belt_2l: 'on',
		wiper_front: 'on',
		steering_deg: 90,
		brake_lights: 'on',
		gear: 'R',
		seat_passenger: 'occupied'
	};
	expect(car(all, { age: 6000 })).toEqual(nothing);
	expect(car(all, { phase: 'connecting' })).toEqual(nothing);
});

test('what is asked often only on its screen is old sooner than its tier says', () => {
	const values = { turn: 'left', lights: 'low', window_fl_pct: 50, belt_2l: 'on' };
	const after = (age: number) => car(values, { age, tier: 'once' });
	expect(after(9000).turn).toBe('left');
	expect(after(9001).turn).toBe('off');
	expect(after(45_000)).toMatchObject({ windows: { fl: 0.5 }, lamps: { low: true } });
	expect(after(45_001)).toMatchObject({ windows: {}, lamps: {}, seats: { '2l': { belt: 'on' } } });
});

test('windows go from 0 to 1 and stay in there, and nearly closed is closed', () => {
	expect(
		car({ window_fl_pct: 25, window_fr_pct: 0, window_rl_pct: 120, window_rr_pct: 2 }).windows
	).toEqual({ fl: 0.25, fr: 0, rl: 1, rr: 0 });
});

test('each beam includes the smaller ones', () => {
	expect(car({ lights: 'off' }).lamps).toEqual({ position: false, low: false, high: false });
	expect(car({ lights: 'position' }).lamps).toEqual({ position: true, low: false, high: false });
	expect(car({ lights: 'low' }).lamps).toEqual({ position: true, low: true, high: false });
	expect(car({ lights: 'high' }).lamps).toEqual({ position: true, low: true, high: true });
	expect(car({ lights: 'constructor' }).lamps).toEqual({});
});

test('the reverse light follows the gear, the others their own key', () => {
	expect(car({ gear: 'R', brake_lights: 'on' }).lamps).toEqual({ reverse: true, brake: true });
	expect(car({ gear: 'D', fog_front: 'on', fog_rear: 'off', cabin_light: 'on' }).lamps).toEqual({
		reverse: false,
		fogFront: true,
		fogRear: false,
		cabin: true
	});
	expect(car({ brake_lights: 'maybe' }).lamps).toEqual({});
});

test('turn signals', () => {
	for (const turn of ['off', 'left', 'right', 'hazard']) expect(car({ turn }).turn).toBe(turn);
	expect(car({ turn: 'both' }).turn).toBe('off');
});

test('someone buckled in is there, and an open belt alone is nobody', () => {
	const { seats } = car({ belt_2l: 'on', belt_2r: 'off', gear: 'P' });
	expect(seats).toEqual({
		'2l': { person: true, belt: 'on', nags: false },
		'2r': { person: false, belt: 'off', nags: false }
	});
});

test('the driver is there once the car goes, or is about to', () => {
	const driver = (values: Record<string, number | string>) => car(values).seats.driver;
	expect(driver({ speed_kmh: 30 })).toEqual({ person: true, belt: 'unknown', nags: false });
	expect(driver({ speed_kmh: 30, belt_driver: 'off' })?.nags).toBe(true);
	expect(driver({ speed_kmh: 0, gear: 'D', belt_driver: 'off' })?.nags).toBe(true);
	expect(driver({ speed_kmh: 0, gear: 'P', belt_driver: 'off' })).toMatchObject({ person: false });
	expect(driver({ speed_kmh: 0 })).toBeUndefined();
});

test('a missing belt still nags at a red light, but not without a link', () => {
	const values = { speed_kmh: 0, belt_driver: 'off' };
	expect(car(values, { driving: true }).seats.driver?.nags).toBe(true);
	expect(car(values, { driving: true, phase: 'connecting' }).seats).toEqual({});
});

test('a belt nags in motion or in a driving gear only', () => {
	const nags = (more: Record<string, number | string>) =>
		car({ seat_passenger: 'occupied', belt_passenger: 'off', ...more }).seats.passenger?.nags;
	expect(nags({})).toBe(false);
	expect(nags({ speed_kmh: 0, gear: 'P' })).toBe(false);
	expect(nags({ speed_kmh: 0, gear: 'D' })).toBe(true);
	expect(nags({ speed_kmh: 0, gear: 'R' })).toBe(true);
	expect(nags({ speed_kmh: 3 })).toBe(true);
	expect(nags({ speed_kmh: 3, belt_passenger: 'on' })).toBe(false);
	expect(nags({ speed_kmh: 3, seat_passenger: 'empty' })).toBe(false);
});

test('the front wheels turn less than the steering wheel, and only so far', () => {
	expect(car({ steering_deg: 150 }).steering).toBe(10);
	expect(car({ steering_deg: -790 }).steering).toBe(-38);
	expect(Object.is(car({ steering_deg: -1 }).steering, 0)).toBe(true);
});
