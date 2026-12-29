/** Belts as words. Who sits where, and whose belt nags, is decided in `living.ts`, so words and picture agree. */

import { plural } from './format';
import type { LivingCar } from './living';

type Seats = LivingCar['seats'];

/** For the road. Undefined when all is well, or nobody knows. Only the front seats can tell that someone sits there. */
export function beltWarning({ driver, passenger }: Seats): string | undefined {
	if (driver?.nags && passenger?.nags) return 'Both front belts are off';
	if (driver?.nags) return 'Your belt is off';
	return passenger?.nags ? 'Passenger’s belt is off' : undefined;
}

/** For the parked car's inside. An empty car has nothing to say. `open` makes it stand out, as in `carLine`. */
export function beltLine(seats: Seats): { text: string; open: boolean } | undefined {
	if (seats.passenger?.person && seats.passenger.belt === 'off')
		return { text: 'Passenger’s belt is off', open: true };
	const on = Object.values(seats).filter(({ belt }) => belt === 'on').length;
	return on ? { text: `${plural(on, 'belt', 'belts')} on`, open: false } : undefined;
}
