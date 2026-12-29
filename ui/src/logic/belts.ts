/** Who wears a belt, as words. Only live values count: an old belt isn't shown. */

import type { CarState } from '../bridge';
import { plural } from './format';
import { liveNum, liveText, read } from './reading';

const beltKeys = [
	'belt_driver',
	'belt_passenger',
	'belt_2l',
	'belt_2c',
	'belt_2r',
	'belt_3l',
	'belt_3r'
];

/** The car moves, or is about to. */
export function going(car: CarState | null, now: number): boolean {
	const gear = liveText(read(car, 'gear', now));
	return (liveNum(read(car, 'speed_kmh', now)) ?? 0) > 0 || ['D', 'B', 'R'].includes(gear ?? '');
}

/** Someone's there, and their belt is off. The driver is there once the car goes. No seat in the back has a sensor. */
function loose(car: CarState | null, now: number) {
	const text = (key: string) => liveText(read(car, key, now));
	return {
		driver: text('belt_driver') === 'off' && going(car, now),
		passenger: text('belt_passenger') === 'off' && text('seat_passenger') === 'occupied'
	};
}

/** For the road. Undefined when all is well, or nobody knows. */
export function beltWarning(car: CarState | null, now: number): string | undefined {
	if (!going(car, now)) return undefined;
	const { driver, passenger } = loose(car, now);
	if (driver && passenger) return 'Both front belts are off';
	if (driver) return 'Your belt is off';
	return passenger ? 'Passenger’s belt is off' : undefined;
}

/** For the parked car's inside. An empty car has nothing to say. */
export function beltLine(car: CarState | null, now: number): string | undefined {
	if (loose(car, now).passenger) return 'Passenger’s belt is off';
	const on = beltKeys.filter((key) => liveText(read(car, key, now)) === 'on').length;
	return on ? `${plural(on, 'belt', 'belts')} on` : undefined;
}
