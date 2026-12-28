import { describe, expect, it } from 'vitest';
import type { TripSummary } from '../bridge';
import {
	byDay,
	clockSpan,
	dayName,
	distance,
	duration,
	electricShare,
	tripLength,
	tripsOf,
	tripTime,
	week,
	type Trip
} from './trips';

const now = new Date(2026, 11, 28, 15, 30).getTime();
const minute = 60_000;
const hour = 60 * minute;
const make = (more: Partial<Trip> = {}): Trip => ({
	id: 'a',
	startedAt: now - 2 * hour,
	endedAt: now - hour,
	startKm: 100,
	endKm: 131,
	movingMs: 50 * minute,
	electricMs: 25 * minute,
	running: false,
	...more
});

describe('one trip', () => {
	it('has a length only with both ends', () => {
		expect(tripLength(make())).toBe(31);
		expect(tripLength(make({ endKm: undefined }))).toBeUndefined();
		expect(tripLength(make({ startKm: undefined }))).toBeUndefined();
		expect(distance(31)).toBe('31 km');
		expect(distance(0)).toBe('Under 1 km');
		expect(distance(1234)).toBe('1\u2009234 km');
	});
	it('says durations in words', () => {
		expect(duration(20_000)).toBe('Under 1 min');
		expect(duration(42 * minute)).toBe('42 min');
		expect(duration(60 * minute)).toBe('1 h');
		expect(duration(59.6 * minute)).toBe('1 h');
		expect(duration(145 * minute)).toBe('2 h 25 min');
	});
	it('gives the electric share of the moving time, and none before it moved', () => {
		expect(electricShare(make())).toBe(50);
		expect(electricShare({ movingMs: 0, electricMs: 0 })).toBeUndefined();
		expect(electricShare({ movingMs: 1000, electricMs: 1200 })).toBe(100);
	});
	it('tells running, ended, and cut off apart', () => {
		expect(clockSpan(make())).toBe('13:30–14:30');
		expect(clockSpan(make({ endedAt: undefined, running: true }))).toBe('Since 13:30');
		expect(clockSpan(make({ endedAt: undefined }))).toBe('From 13:30');
		expect(tripTime(make(), now)).toBe(hour);
		expect(tripTime(make({ endedAt: undefined, running: true }), now)).toBe(2 * hour);
		expect(tripTime(make({ endedAt: undefined }), now)).toBeUndefined();
	});
});

describe('the list', () => {
	it('names days by the calendar', () => {
		const at = (day: number, hours: number) => new Date(2026, 11, day, hours).getTime();
		expect(dayName(at(28, 0), now)).toBe('Today');
		expect(dayName(at(27, 23), now)).toBe('Yesterday');
		expect(dayName(at(26, 23), now)).toBe('Saturday 2026-12-26');
		// The night the clocks change is an hour short.
		const monday = new Date(2026, 2, 30, 0, 30).getTime();
		expect(dayName(new Date(2026, 2, 29, 0, 10).getTime(), monday)).toBe('Yesterday');
	});
	it('groups them, newest first', () => {
		const trips = [
			make(),
			make({ id: 'b', startedAt: now - 4 * hour }),
			make({ id: 'c', startedAt: now - 24 * hour })
		];
		expect(byDay(trips, now).map(({ name, trips }) => [name, trips.length])).toEqual([
			['Today', 2],
			['Yesterday', 1]
		]);
	});
	it('sums up the last seven days', () => {
		const old = make({ id: 'old', startedAt: now - 8 * 24 * hour, endKm: 900 });
		const unknown = make({ id: 'x', endKm: undefined, electricMs: 50 * minute });
		expect(week([make(), unknown, old], now)).toEqual({ km: 31, electric: 75 });
		expect(week([], now)).toEqual({ km: undefined, electric: undefined });
	});
});

describe('the running trip', () => {
	const current = { id: 'now', startedAt: now - 10 * minute, startKm: 131 };
	const summary: TripSummary = { ...current, endKm: 133, movingMs: 1, electricMs: 1 };
	it('shows before the phone has summed it up', () => {
		const [first, second] = tripsOf([make()], current, 134);
		expect(first).toMatchObject({ id: 'now', running: true, endKm: 134 });
		expect(second.running).toBe(false);
	});
	it('follows the odometer, and is there once', () => {
		const list = tripsOf([summary], current, 135);
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({ running: true, endKm: 135 });
		expect(tripsOf([summary], current, undefined)[0].endKm).toBe(133);
	});
	it('takes one that never ended for cut off', () => {
		expect(tripsOf([summary], undefined, 500)[0]).toMatchObject({ running: false, endKm: 133 });
	});
});
