/** What Drive's picture shows of the road, and from where it looks. */

import type { CarState } from '../bridge';
import { liveNum, liveText, read } from './reading';

/** Near the car for maneuvering, or from higher up with the road ahead. */
export interface DriveView {
	view: 'close' | 'road';
	/** Since when the car has been slow, on the road view. */
	slowSince?: number;
}
export const closeView: DriveView = { view: 'close' };

/** David's parking lot is 20 km/h and the street behind it 30, so 25 tells them apart. */
const roadAbove = 25;
/** Well below it, and only after a while, so a tight corner doesn't move the camera twice. */
const closeBelow = 12;
export const slowFor = 4000;

export function nextView(
	previous: DriveView,
	state: CarState | null,
	now: number,
	driving: boolean
): DriveView {
	if (!driving) return closeView;
	const speed = liveNum(read(state, 'speed_kmh', now));
	if (speed === undefined) return previous;
	if (previous.view === 'close') return speed > roadAbove ? { view: 'road' } : previous;
	if (speed >= closeBelow) return previous.slowSince === undefined ? previous : { view: 'road' };
	const slowSince = previous.slowSince ?? now;
	return now - slowSince >= slowFor ? closeView : { view: 'road', slowSince };
}

export interface Road {
	/** The lane lines that the car's camera sees now. */
	left: boolean;
	right: boolean;
	/** The line that the car just crosses. */
	departure: 'left' | 'right' | 'none';
	/** Meters to the car ahead. */
	lead?: number;
}
export const noRoad: Road = { left: false, right: false, departure: 'none' };

/** Older than this, the car ahead may be anywhere. */
const leadFor = 2000;
/** Farther away it'd be a few pixels, and the sensor's word is weak. */
const leadUpTo = 80;

export function roadOf(state: CarState | null, now: number): Road {
	const text = (key: string) => liveText(read(state, key, now));
	const departure = text('lane_departure');
	const ahead = read(state, 'lead_m', now);
	const meters = ahead.kind === 'live' && ahead.age < leadFor ? ahead.num : undefined;
	return {
		left: text('lane_left') === 'seen',
		right: text('lane_right') === 'seen',
		departure: departure === 'left' || departure === 'right' ? departure : 'none',
		// Tenths, so noise doesn't redraw the picture.
		lead:
			meters !== undefined && meters > 0 && meters <= leadUpTo
				? Math.round(meters * 10) / 10
				: undefined
	};
}
