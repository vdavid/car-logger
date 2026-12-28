import type { CarState } from '../bridge';
import { liveNum, liveText, read } from './reading';

export interface Mode {
	driving: boolean;
	/** When the car was last known to be on the way. */
	at: number;
}

export const parked: Mode = { driving: false, at: 0 };

/** Without a gear, standing still this long is parked. Shorter, and every red light would swap the screen. */
export const stillFor = 90_000;
/** A link that drops on the road keeps the driving screen this long. */
export const lostFor = 5 * 60_000;

export function nextMode(previous: Mode, state: CarState, now: number): Mode {
	const keep = (ms: number): Mode =>
		previous.driving && now - previous.at < ms ? previous : parked;
	const { phase } = state.link;
	if (phase === 'adapter-only' || phase === 'stopped') return parked;
	if (phase !== 'live') return keep(lostFor);

	const speed = liveNum(read(state, 'speed_kmh', now));
	if (speed !== undefined && speed > 0) return { driving: true, at: now };
	const gear = liveText(read(state, 'gear', now));
	if (gear) return gear === 'P' ? parked : { driving: true, at: now };
	return keep(speed === 0 ? stillFor : lostFor);
}
