import { describe, expect, it } from 'vitest';
import type { CarState } from '../bridge';
import { closeView, nextView, noRoad, roadOf, slowFor, type DriveView } from './road';

const now = 1_800_000_000_000;
const car = (values: Record<string, number | string>, age = 0, phase = 'live') =>
	({
		now,
		link: { phase, since: 0 },
		signals: Object.fromEntries(
			Object.entries(values).map(([key, value]) => [
				key,
				{
					...(typeof value === 'number' ? { num: value } : { text: value }),
					ts: now - age,
					tier: 'fast'
				}
			])
		)
	}) as unknown as CarState;

describe('the driving view', () => {
	const at = (view: DriveView, speed: number | undefined, later = 0, driving = true) => {
		const state = car(speed === undefined ? {} : { speed_kmh: speed });
		if (state.signals.speed_kmh) state.signals.speed_kmh.ts = now + later;
		return nextView(view, state, now + later, driving);
	};
	const road: DriveView = { view: 'road' };
	it('looks at the road above a parking lot’s speed', () => {
		expect(at(closeView, 20).view).toBe('close');
		expect(at(closeView, 25).view).toBe('close');
		expect(at(closeView, 28).view).toBe('road');
	});
	it('comes back only after a few slow seconds', () => {
		expect(at(road, 15)).toBe(road);
		const slow = at(road, 8);
		expect(slow.view).toBe('road');
		expect(at(slow, 5, slowFor - 1).view).toBe('road');
		expect(at(slow, 0, slowFor).view).toBe('close');
		// A corner taken at a crawl starts the count anew.
		const again = at(at(slow, 14, 3000), 8, 3200);
		expect(at(again, 8, slowFor + 100).view).toBe('road');
	});
	it('stays while the speed is unknown, and is close when parked', () => {
		expect(at(road, undefined)).toBe(road);
		expect(at(closeView, undefined)).toBe(closeView);
		expect(at(road, 60, 0, false)).toBe(closeView);
	});
});

describe('the road', () => {
	it('shows only what the car sees now', () => {
		expect(roadOf(null, now)).toEqual({ ...noRoad, lead: undefined });
		const seen = { lane_left: 'orange', lane_right: 'faded', lead_m: 31.26 };
		expect(roadOf(car(seen), now)).toEqual({
			left: true,
			right: false,
			departure: 'left',
			lead: 31.3
		});
		expect(roadOf(car(seen, 6000), now)).toEqual({ ...noRoad, lead: undefined });
		expect(roadOf(car(seen, 0, 'connecting'), now)).toEqual({ ...noRoad, lead: undefined });
	});
	it('understands the phone’s words for the lines', () => {
		const lines = (left: string, right: string, age = 0) => {
			const road = roadOf(car({ lane_left: left, lane_right: right }, age), now);
			return [road.left, road.right, road.departure];
		};
		expect(lines('solid', 'solid')).toEqual([true, true, 'none']);
		expect(lines('faded', 'none')).toEqual([false, false, 'none']);
		expect(lines('solid', 'orange')).toEqual([true, true, 'right']);
		// Crossed a while ago, it's a plain line again.
		expect(lines('solid', 'orange', 2500)).toEqual([true, true, 'none']);
	});
	it('drops a lane line after three seconds, however slow its tier', () => {
		const at = (age: number) => {
			const state = car({ lane_left: 'solid', lane_right: 'orange' }, age);
			for (const key of ['lane_left', 'lane_right']) state.signals[key].tier = 'slow';
			const road = roadOf(state, now);
			return [road.left, road.right];
		};
		expect(at(2900)).toEqual([true, true]);
		expect(at(3000)).toEqual([false, false]);
		expect(at(120_000)).toEqual([false, false]);
	});
	it('drops the car ahead after two seconds, and beyond 80 m', () => {
		const lead = (meters: number, age = 0) => roadOf(car({ lead_m: meters }, age), now).lead;
		expect(lead(20, 1900)).toBe(20);
		expect(lead(20, 2000)).toBeUndefined();
		expect(lead(80)).toBe(80);
		expect(lead(95)).toBeUndefined();
		expect(lead(0)).toBeUndefined();
	});
});
