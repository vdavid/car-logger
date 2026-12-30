import type { CarState } from '../bridge';
import { liveNum, liveText, read } from './reading';
import { parkOrNeutral } from './telltales';

export interface Mode {
	driving: boolean;
	/** When the car last moved, or was put into gear to set off. */
	at: number;
	/** When it last told its speed or gear. */
	heard: number;
	/** What it did since it was last in P: nothing yet, driven forward, or reversed after that. */
	way: 'none' | 'forward' | 'back';
}

export const parked: Mode = { driving: false, at: 0, heard: 0, way: 'none' };

/** Without a gear, standing still this long is parked. Shorter, and every red light would swap the screen. */
export const stillFor = 90_000;
/** Standing this long after reversing is parked: David backs into his spots, and nobody reverses up to a red light. */
export const parkedAfterReverse = 5000;
/** A link that drops on the road keeps the driving screen this long. */
export const lostFor = 5 * 60_000;
/** No car goes this fast in P, so then it's the gear that's wrong. */
const tooFastForP = 10;

export function nextMode(previous: Mode, state: CarState, now: number): Mode {
	const { phase } = state.link;
	if (phase === 'adapter-only' || phase === 'stopped') return parked;
	const speed = liveNum(read(state, 'speed_kmh', now));
	const told = liveText(read(state, 'gear', now));
	// Not knowing which of the two is like no gear at all: the time decides.
	const gear = told === parkOrNeutral ? undefined : told;
	if (phase !== 'live' || (speed === undefined && !told))
		return previous.driving && now - previous.heard < lostFor ? previous : parked;

	if (gear === 'P' && !(speed && speed > tooFastForP)) return parked;
	// In R before it ever drove forward, the car is backing out of its spot, and may well wait there.
	const way = gear === 'R' && previous.way === 'forward' ? 'back' : previous.way;
	if (speed) {
		// Rolling in N says nothing new.
		return {
			driving: true,
			at: now,
			heard: now,
			way: gear === 'N' || gear === 'R' || told === parkOrNeutral ? way : 'forward'
		};
	}
	const stood = now - previous.at;
	const still = { ...previous, heard: now, way };
	if (way === 'back' && (!previous.driving || (speed === 0 && stood >= parkedAfterReverse)))
		return { ...still, driving: false };
	if (gear) return { ...still, driving: true, at: previous.driving ? previous.at : now };
	return previous.driving && stood < (speed === 0 ? stillFor : lostFor) ? still : parked;
}
