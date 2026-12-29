/** What the Car screen says while the car isn't connected. */

import type { CarState, Phase } from '../bridge';
import { ago, number } from './format';
import {
	clockSpan,
	dayName,
	distance,
	duration,
	electricShare,
	tripLength,
	tripTime,
	type Trip
} from './trips';

/** These need David. In any other phase, waiting is fine. */
const troubles: Phase[] = ['no-permission', 'bluetooth-off', 'not-paired', 'car-silent'];
export const needsHim = (phase: Phase | undefined) => !!phase && troubles.includes(phase);

export interface Headline {
	title: string;
	note?: string;
	/** No other message has the button for it. */
	canReconnect: boolean;
}

/** “Parked” takes the phone's word for it. A car that was lost on the road is only somewhere. */
export function headline(car: CarState, trips: Trip[], now: number): Headline | undefined {
	const { phase, detail } = car.link;
	// Someone's in it, so where it stood is no news.
	if (phase === 'car-silent') return undefined;
	const seen = lastSeen(car, trips);
	const trouble = needsHim(phase);
	const since = (ts: number) => (now - ts < 60_000 ? 'just now' : ago(now - ts));
	const known = car.parked
		? `Parked ${since(car.parked.at)}`
		: seen !== undefined
			? `Last connected ${since(seen)}`
			: undefined;
	if (!known && trouble) return undefined;
	return {
		title: known ?? 'Nothing from the car yet',
		note: trouble
			? undefined
			: phase === 'connecting'
				? (detail ?? 'Looking for the car')
				: phase === 'adapter-only'
					? 'The car is off'
					: (firstTime(known) ?? detail),
		canReconnect: !trouble
	};
}
const firstTime = (known: string | undefined) =>
	known ? undefined : 'After the first drive, its last values and its parking spot show up here.';

function lastSeen(car: CarState, trips: Trip[]): number | undefined {
	const times = [
		...Object.values(car.signals).map(({ ts }) => ts),
		...trips.map(({ endedAt }) => endedAt ?? 0)
	];
	const last = Math.max(0, ...times);
	return last > 0 ? last : undefined;
}

/** The last drive that went somewhere. Switching the car on and off is a trip too. */
export const lastDrive = (trips: Trip[]) =>
	trips.find((trip) => !trip.running && trip.movingMs > 0);

export function driveLine(trip: Trip, now: number): { value: string; note: string } {
	const km = tripLength(trip);
	const time = tripTime(trip, now);
	const electric = electricShare(trip);
	const length = km !== undefined ? distance(km) : time !== undefined ? duration(time) : undefined;
	const share = electric === undefined ? undefined : `${electric}% electric`;
	return {
		value: [length, share].filter(Boolean).join(', '),
		note: `${dayName(trip.startedAt, now)}, ${clockSpan(trip)}`
	};
}

/** Below this, the spot is as good as any on a map. */
const rough = 50;
export function roughLine(radiusM: number): string | undefined {
	if (radiusM <= rough) return undefined;
	return `Rough spot: within ${number(Math.ceil(radiusM / 10) * 10)} m`;
}
