/** The modes David picks with the buttons by the gear lever, in the words of the car's own dashboard. */

import type { CarState } from '../bridge';
import type { IconName } from './icons';
import { liveText, read } from './reading';

export interface ModeWord {
	word: 'ECO' | 'PWR' | 'EV';
	/** For screen readers. */
	name: string;
	icon: IconName;
}

const drive: Record<string, ModeWord> = {
	eco: { word: 'ECO', name: 'Eco mode', icon: 'leaf' },
	power: { word: 'PWR', name: 'Power mode', icon: 'chevrons-up' }
};
const ev: ModeWord = { word: 'EV', name: 'EV mode', icon: 'car-electric-outline' };

/**
 * Only what's on, and only while it's live. Normal mode has no word, as on the dashboard. EV mode goes together with both
 * others (owner's manual of the Prius v, "EV drive mode"), so it comes on top.
 */
export function modesOf(car: CarState | null, now: number): ModeWord[] {
	const mode = liveText(read(car, 'drive_mode', now));
	const electric = read(car, 'ev_mode', now);
	const on =
		electric.kind === 'live' &&
		(electric.num === 1 || ['on', 'true'].includes(electric.text ?? ''));
	return [
		...(mode !== undefined && Object.hasOwn(drive, mode) ? [drive[mode]] : []),
		...(on ? [ev] : [])
	];
}
