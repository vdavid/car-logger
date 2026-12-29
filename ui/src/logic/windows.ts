/** The four windows that open. The car most likely tells quarters only, so words never say a percentage. */

import type { CarState } from '../bridge';
import { liveNum, read } from './reading';

export const windows = [
	{ key: 'window_fl_pct', place: 'window-fl', name: 'Driver’s window' },
	{ key: 'window_fr_pct', place: 'window-fr', name: 'Passenger window' },
	{ key: 'window_rl_pct', place: 'window-rl', name: 'Rear left window' },
	{ key: 'window_rr_pct', place: 'window-rr', name: 'Rear right window' }
] as const;

export type WindowPlace = (typeof windows)[number]['place'];
/** From 0, closed, to 100, open. Missing is unknown: only a live number counts. */
export type WindowsOpen = Partial<Record<WindowPlace, number>>;

/** A sensor that isn't quite at its end still means closed. */
const closedBelow = 3;

export function windowsOpen(car: CarState | null, now: number): WindowsOpen {
	const known = windows.flatMap(({ key, place }) => {
		const percent = liveNum(read(car, key, now));
		if (percent === undefined) return [];
		return [[place, percent < closedBelow ? 0 : Math.min(100, percent)]];
	});
	return Object.fromEntries(known);
}

/** Undefined for a closed one. */
export function howOpen(percent: number): string | undefined {
	if (percent < closedBelow) return undefined;
	if (percent < 12.5) return 'a crack open';
	if (percent < 37.5) return 'a quarter open';
	if (percent < 62.5) return 'half open';
	if (percent < 87.5) return 'three quarters open';
	return 'open';
}
