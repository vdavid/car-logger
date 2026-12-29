/**
 * What the sensors say about the car's body, for the 3D model. Only live values count, and whatever isn't known is
 * left out: a stale lamp or belt would be a lie.
 */
import type { CarState } from '../bridge';
import { liveNum, liveText, read } from './reading';
import { windowsOpen } from './windows';

export const corners = ['fl', 'fr', 'rl', 'rr'] as const;
export type Corner = (typeof corners)[number];
export type Lamp =
	'position' | 'low' | 'high' | 'fogFront' | 'fogRear' | 'brake' | 'reverse' | 'cabin';
export type Turn = 'off' | 'left' | 'right' | 'hazard';
export type Belt = 'on' | 'off' | 'unknown';
export interface SeatState {
	person: boolean;
	belt: Belt;
	/** Someone sits there without a belt, and the car drives or is about to. */
	nags: boolean;
}

/** Left and right are the car's own, and the driver sits on the left. */
export const seats = [
	{ seat: 'driver', key: 'belt_driver' },
	{ seat: 'passenger', key: 'belt_passenger' },
	{ seat: '2l', key: 'belt_2l' },
	{ seat: '2c', key: 'belt_2c' },
	{ seat: '2r', key: 'belt_2r' },
	{ seat: '3l', key: 'belt_3l' },
	{ seat: '3r', key: 'belt_3r' }
] as const;
export type Seat = (typeof seats)[number]['seat'];

export interface LivingCar {
	/** 0 is closed, 1 is open. */
	windows: Partial<Record<Corner, number>>;
	lamps: Partial<Record<Lamp, boolean>>;
	turn: Turn;
	seats: Partial<Record<Seat, SeatState>>;
	wipers: { front: boolean; rear: boolean };
	/** Degrees at the road wheels. Positive is left, which nobody has checked on the car yet. */
	steering: number;
}

/** Turns of the steering wheel per turn of the road wheels, about. */
const steeringRatio = 15;
const mostSteering = 38;

/** Which lamps burn in each position of the light switch. */
const beams: Record<string, Record<'position' | 'low' | 'high', boolean>> = {
	off: { position: false, low: false, high: false },
	position: { position: true, low: false, high: false },
	low: { position: true, low: true, high: false },
	high: { position: true, low: true, high: true }
};
const switched = [
	['fogFront', 'fog_front'],
	['fogRear', 'fog_rear'],
	['brake', 'brake_lights'],
	['cabin', 'cabin_light']
] as const;
const turns: readonly string[] = ['left', 'right', 'hazard'] satisfies Turn[];
const own = <T>(all: Record<string, T>, key: string | undefined) =>
	key !== undefined && Object.hasOwn(all, key) ? all[key] : undefined;
const between = (least: number, value: number, most: number) =>
	Math.min(most, Math.max(least, value));

/** The car moves, or is about to. */
export function underway(state: CarState | null, now: number): boolean {
	const gear = liveText(read(state, 'gear', now));
	return (liveNum(read(state, 'speed_kmh', now)) ?? 0) > 0 || ['D', 'B', 'R'].includes(gear ?? '');
}

/** `driving` is the mode (`mode.ts`), which outlasts a red light: the driver is there, and the belts still matter. */
export function livingCar(state: CarState | null, now: number, driving: boolean): LivingCar {
	const num = (key: string) => liveNum(read(state, key, now));
	const text = (key: string) => liveText(read(state, key, now));
	const onOff = (key: string) => {
		const word = text(key);
		return word === 'on' ? true : word === 'off' ? false : undefined;
	};

	const windows: LivingCar['windows'] = {};
	const open = windowsOpen(state, now);
	for (const corner of corners) {
		const percent = open[`window-${corner}`];
		// In hundredths, so noise doesn't redraw the picture.
		if (percent !== undefined) windows[corner] = Math.round(percent) / 100;
	}

	const gear = text('gear');
	const lamps: LivingCar['lamps'] = { ...own(beams, text('lights')) };
	for (const [lamp, key] of switched) {
		const on = onOff(key);
		if (on !== undefined) lamps[lamp] = on;
	}
	if (gear !== undefined) lamps.reverse = gear === 'R';

	const going = driving && state?.link.phase === 'live';
	const passenger = text('seat_passenger');
	const people: LivingCar['seats'] = {};
	for (const { seat, key } of seats) {
		const on = onOff(key);
		const person =
			on === true ||
			(seat === 'driver' && going) ||
			(seat === 'passenger' && passenger === 'occupied');
		if (on === undefined && !person) continue;
		const belt: Belt = on === undefined ? 'unknown' : on ? 'on' : 'off';
		people[seat] = { person, belt, nags: person && belt === 'off' && going };
	}

	const turn = text('turn');
	const steering = between(-mostSteering, (num('steering_deg') ?? 0) / steeringRatio, mostSteering);
	return {
		windows,
		lamps,
		turn: turn !== undefined && turns.includes(turn) ? (turn as Turn) : 'off',
		seats: people,
		wipers: { front: onOff('wiper_front') ?? false, rear: onOff('wiper_rear') ?? false },
		// Half degrees, for the same reason. `|| 0` drops the minus of -0.
		steering: Math.round(steering * 2) / 2 || 0
	};
}
