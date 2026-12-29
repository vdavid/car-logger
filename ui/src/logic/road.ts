/** What Drive's picture shows of the road, and from where it looks. */

import type { CarState } from '../bridge';
import { liveNum, read, type Reading } from './reading';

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

/** Older than this, the car ahead may be anywhere, and a crossed line is behind us. */
const nowFor = 2000;
/** And a lane line from before says nothing about this stretch of road. */
const lineFor = 3000;
/** Farther away it'd be a few pixels, and the sensor's word is weak. */
const leadUpTo = 80;

/**
 * The words are the phone's (`Broadcasts.kt`). As opendbc's `toyotacan.py` sends them, `faded` is a line that the camera doesn't
 * see, and `orange` is the one being crossed. `lane_departure` only says that there's a warning, not on which side.
 */
const seen = (line: Reading) =>
	line.kind === 'live' && line.age < lineFor && (line.text === 'solid' || line.text === 'orange');

export function roadOf(state: CarState | null, now: number): Road {
	const [left, right] = ['lane_left', 'lane_right'].map((key) => read(state, key, now));
	const crossed = (line: Reading) =>
		line.kind === 'live' && line.text === 'orange' && line.age < nowFor;
	const [overLeft, overRight] = [crossed(left), crossed(right)];
	const ahead = read(state, 'lead_m', now);
	const meters = ahead.kind === 'live' && ahead.age < nowFor ? ahead.num : undefined;
	return {
		left: seen(left),
		right: seen(right),
		departure: overLeft === overRight ? 'none' : overLeft ? 'left' : 'right',
		// Tenths, so noise doesn't redraw the picture.
		lead:
			meters !== undefined && meters > 0 && meters <= leadUpTo
				? Math.round(meters * 10) / 10
				: undefined
	};
}
