/** Which screen is open, and when it changes by itself. */

import type { Mode } from './mode';

export const screenNames = ['drive', 'car', 'energy', 'trips', 'service'] as const;
export type ScreenName = (typeof screenNames)[number];

export interface Navigation {
	screen: ScreenName;
	/** When David last picked a screen. */
	chosenAt: number;
	/** Drive, held back because of a choice he just made. */
	waiting: boolean;
}

export const firstScreen: Navigation = { screen: 'car', chosenAt: -Infinity, waiting: false };

/** A choice this fresh holds an automatic change back. */
export const justNow = 30_000;

/** Any choice also cancels a change that was waiting. */
export const choose = (screen: ScreenName, now: number): Navigation => ({
	screen,
	chosenAt: now,
	waiting: false
});

/**
 * Setting off opens Drive. After a fresh choice it comes half a minute late, so the speed never takes a tap on the road;
 * Energy, picked just before, stays for the drive. Parking opens Car, unless David picked something since the car
 * stopped.
 */
export function navigate(nav: Navigation, before: Mode, after: Mode, now: number): Navigation {
	const fresh = now - nav.chosenAt < justNow;
	if (after.driving && !before.driving) {
		if (!fresh) return open(nav, 'drive');
		return nav.screen === 'energy' ? nav : { ...nav, waiting: true };
	}
	if (!after.driving && before.driving) {
		const sinceStopping = nav.chosenAt >= before.at;
		return fresh || sinceStopping ? { ...nav, waiting: false } : open(nav, 'car');
	}
	return nav.waiting && !fresh ? open(nav, 'drive') : nav;
}

const open = (nav: Navigation, screen: ScreenName): Navigation => ({
	...nav,
	screen,
	waiting: false
});
