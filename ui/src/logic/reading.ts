import type { CarState, Tier } from '../bridge';

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;

/** A value older than this isn't live any more: a few missed rounds of its tier. */
export const liveFor: Record<Tier, number> = {
	fast: 5 * second,
	quick: 8 * second,
	medium: 30 * second,
	slow: 150 * second,
	once: 11 * minute
};

/**
 * The phone asks for these often only while a screen shows them (`showing.ts`), so their tier says nothing about how soon they're old. A turn signal is over in seconds.
 */
const watched: Record<string, number> = {
	turn: 9 * second,
	...Object.fromEntries(
		['lights', 'fog_front', 'window_fl_pct', 'window_fr_pct', 'window_rl_pct', 'window_rr_pct'].map(
			(key) => [key, 45 * second]
		)
	)
};

/** After this, the last value says nothing about now, so it's gone. The odometer's tier keeps its last value. */
export const shownFor: Record<Tier, number> = {
	fast: 2 * minute,
	quick: 2 * minute,
	medium: 30 * minute,
	slow: 12 * hour,
	once: Infinity
};

export type Reading =
	{ kind: 'missing' } | { kind: 'live' | 'old'; num?: number; text?: string; age: number };

/** The last value, however old it is, for the screens without the car. It's never a live one there. */
export const lastKnown = (state: CarState | null, key: string, now: number): Reading =>
	read(state, key, now, true);

/** Without a live link every value is an old one, however recent. */
export function read(state: CarState | null, key: string, now: number, forever = false): Reading {
	const signal = state?.signals[key];
	if (!state || !signal) return { kind: 'missing' };
	if (signal.num === undefined && signal.text === undefined) return { kind: 'missing' };
	if (signal.num !== undefined && !Number.isFinite(signal.num)) return { kind: 'missing' };
	const age = Math.max(0, now - signal.ts);
	if (!forever && age > shownFor[signal.tier]) return { kind: 'missing' };
	const live =
		state.link.phase === 'live' && age <= Math.min(liveFor[signal.tier], watched[key] ?? Infinity);
	return { kind: live ? 'live' : 'old', num: signal.num, text: signal.text, age };
}

/**
 * For what moves by the second, like the power: five seconds later, a number still says about what goes on, also when the link just dropped. The screens dim it by its age.
 */
export const recentNum = (reading: Reading) =>
	reading.kind !== 'missing' && reading.age <= liveFor.fast ? reading.num : undefined;

export const liveNum = (reading: Reading) => (reading.kind === 'live' ? reading.num : undefined);
export const liveText = (reading: Reading) => (reading.kind === 'live' ? reading.text : undefined);

/** The phone's clock now. It keeps going when the app goes quiet, so its last values still age. */
export function clock(state: CarState, receivedAt: number, wall: number): number {
	return state.now + Math.max(0, wall - receivedAt);
}
