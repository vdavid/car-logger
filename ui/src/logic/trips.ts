import type { CarState, TripSummary } from '../bridge';
import { number } from './format';

const minute = 60_000;
const day = 24 * 60 * minute;

export interface Trip extends TripSummary {
	running: boolean;
}

/**
 * Newest first. The running trip is the one the state names: another without an end was cut off. It shows up before the
 * phone has a summary for it, and its km follow the odometer.
 */
export function tripsOf(
	summaries: TripSummary[],
	current: CarState['trip'],
	odometer: number | undefined
): Trip[] {
	const list = summaries.map((trip): Trip => {
		const running = trip.id === current?.id && trip.endedAt === undefined;
		if (!running) return { ...trip, running };
		const ends = [trip.endKm, odometer].filter((km) => km !== undefined);
		return { ...trip, running, endKm: ends.length ? Math.max(...ends) : undefined };
	});
	if (current && !summaries.some(({ id }) => id === current.id))
		list.push({ ...current, endKm: odometer, movingMs: 0, electricMs: 0, running: true });
	return list.sort((a, b) => b.startedAt - a.startedAt);
}

export function tripLength(trip: TripSummary): number | undefined {
	if (trip.startKm === undefined || trip.endKm === undefined) return undefined;
	return Math.max(0, trip.endKm - trip.startKm);
}

/** The odometer counts whole kilometers, so a trip around the block may read 0. */
export const distance = (km: number) => (km < 1 ? 'Under 1 km' : `${number(Math.floor(km))} km`);

export function duration(ms: number): string {
	const minutes = Math.round(ms / minute);
	if (minutes < 1) return 'Under 1 min';
	if (minutes < 60) return `${minutes} min`;
	const rest = minutes % 60;
	return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** Undefined when it never ended: how long it took is then unknown. */
export function tripTime(trip: Trip, now: number): number | undefined {
	const end = trip.running ? now : trip.endedAt;
	return end === undefined ? undefined : Math.max(0, end - trip.startedAt);
}

/** Share of the moving time with the engine off, 0 to 100. Undefined before the car has moved. */
export function electricShare(trip: Pick<TripSummary, 'movingMs' | 'electricMs'>) {
	if (!(trip.movingMs > 0)) return undefined;
	return Math.round(Math.min(1, Math.max(0, trip.electricMs / trip.movingMs)) * 100);
}

const two = (value: number) => String(value).padStart(2, '0');
export function clockTime(ts: number): string {
	const date = new Date(ts);
	return `${two(date.getHours())}:${two(date.getMinutes())}`;
}
export function clockSpan(trip: Trip): string {
	const start = clockTime(trip.startedAt);
	if (trip.running) return `Since ${start}`;
	return trip.endedAt === undefined ? `From ${start}` : `${start}–${clockTime(trip.endedAt)}`;
}

export const isoDay = (date: Date) =>
	`${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** By the calendar, so the nights when the clocks change count right too. */
export function dayName(ts: number, now: number): string {
	const date = new Date(ts);
	const back = (days: number) => {
		const then = new Date(now);
		then.setDate(then.getDate() - days);
		return isoDay(then);
	};
	const iso = isoDay(date);
	if (iso === back(0)) return 'Today';
	if (iso === back(1)) return 'Yesterday';
	return `${weekdays[date.getDay()]} ${iso}`;
}

/** In the middle of a sentence: “today”, or the date alone. */
export const dayInText = (ts: number, now: number) =>
	dayName(ts, now)
		.replace(/^\w+ (?=\d)/, '')
		.toLowerCase();

export interface Day {
	name: string;
	trips: Trip[];
}
export function byDay(trips: Trip[], now: number): Day[] {
	const days: Day[] = [];
	for (const trip of trips) {
		const name = dayName(trip.startedAt, now);
		if (days.at(-1)?.name === name) days.at(-1)!.trips.push(trip);
		else days.push({ name, trips: [trip] });
	}
	return days;
}

/** The headline: the last seven days. Trips without a known length are left out of the km. */
export function week(trips: Trip[], now: number): { km?: number; electric?: number } {
	const recent = trips.filter((trip) => now - trip.startedAt < 7 * day);
	const lengths = recent.map(tripLength).filter((km) => km !== undefined);
	const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
	return {
		km: lengths.length ? sum(lengths) : undefined,
		electric: electricShare({
			movingMs: sum(recent.map((trip) => trip.movingMs)),
			electricMs: sum(recent.map((trip) => trip.electricMs))
		})
	};
}
