/** The lamps above the speed, as on a dashboard: only what's on, and only while it's live. */

import type { CarState } from '../bridge';
import { underway } from './living';
import { liveText, read } from './reading';

export type Lamp = 'position' | 'low' | 'high' | 'fog-front' | 'fog-rear' | 'brake';

export interface Telltales {
	/** The car tells about some lamp, so the row keeps its place: the speed shouldn't jump with every turn signal. */
	known: boolean;
	left: boolean;
	right: boolean;
	lamps: { lamp: Lamp; name: string; warn: boolean }[];
}

export function telltalesOf(car: CarState | null, now: number): Telltales {
	const text = (key: string) => liveText(read(car, key, now));
	const [turn, lights, front, rear, brake] = [
		'turn',
		'lights',
		'fog_front',
		'fog_rear',
		'parking_brake'
	].map(text);
	const lamps: Telltales['lamps'] = [];
	const add = (on: boolean, lamp: Lamp, name: string, warn = false) =>
		on && lamps.push({ lamp, name, warn });
	add(lights === 'position', 'position', 'Position lights');
	add(lights === 'low' || lights === 'high', 'low', 'Low beam');
	add(lights === 'high', 'high', 'High beam');
	add(front === 'on', 'fog-front', 'Front fog lights');
	add(rear === 'on', 'fog-rear', 'Rear fog light');
	add(brake === 'on', 'brake', 'Parking brake', underway(car, now));
	return {
		known: [turn, lights, front, rear, brake].some((value) => value !== undefined),
		left: turn === 'left' || turn === 'hazard',
		right: turn === 'right' || turn === 'hazard',
		lamps
	};
}

export const gears = ['P', 'R', 'N', 'D', 'B'];
/** For a source that may be unable to tell these two apart. */
export const parkOrNeutral = 'P/N';
