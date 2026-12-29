import { expect, it } from 'vitest';
import { openness } from '../logic/doors';
import {
	distance,
	drivingView,
	ease,
	flight,
	energyView,
	nearestTurn,
	parkedView,
	roadView,
	turned,
	viewOf
} from './camera';

it('lands exactly, so drawing stops', () => {
	let value = 0;
	let steps = 0;
	while (value !== 1 && steps < 500) {
		value = ease(value, 1, 16);
		steps++;
	}
	expect(value).toBe(1);
	expect(steps).toBeLessThan(80);
});
it('flies from exactly here to exactly there, never backwards', () => {
	const from = { azimuth: 0.6, elevation: 0.2, away: 9, at: [0, 0.7, 0] };
	const to = { azimuth: 3.6, elevation: 0.3, away: 12, at: [0, 0, 5] };
	expect(flight(from, to, 0)).toEqual(from);
	expect(flight(from, to, 1).azimuth).toBeCloseTo(3.6);
	expect(flight(from, to, 1).away).toBeCloseTo(12);
	const way = Array.from({ length: 21 }, (_, i) => flight(from, to, i / 20).azimuth);
	expect(way.every((azimuth, i) => i === 0 || azimuth >= way[i - 1])).toBe(true);
});
it('doesn’t turn on the road view', () => {
	expect(turned(roadView, 50, 50)).toBe(roadView);
});
it('takes the short way back after a few turns', () => {
	const spun = turned(parkedView, -2000, 0);
	expect(
		Math.abs(nearestTurn(spun.azimuth, drivingView).azimuth - spun.azimuth)
	).toBeLessThanOrEqual(Math.PI);
});
it('turns to what is open, and stays put otherwise', () => {
	const closed = openness(null, 0);
	expect(viewOf(closed)).toEqual(parkedView);
	expect(viewOf({ ...closed, 'door-fl': 'open' })).toEqual(parkedView);
	expect(viewOf({ ...closed, 'door-rr': 'open' }).azimuth).toBeLessThan(0);
	expect(viewOf(closed, { fr: 0.5, fl: 0 }).azimuth).toBeLessThan(0);
	expect(viewOf(closed, { fr: 0.5, rl: 0.5 })).toEqual(parkedView);
	expect(Math.cos(viewOf({ ...closed, tailgate: 'open' }).azimuth)).toBeLessThan(0);
	expect(Math.cos(viewOf({ ...closed, tailgate: 'open', hood: 'open' }).azimuth)).toBeGreaterThan(
		0
	);
});
it('never goes under the ground', () => {
	expect(turned(parkedView, 0, -5000).elevation).toBeGreaterThan(0);
});
it('stands further back in a narrow box', () => {
	expect(distance(parkedView, 300, 400)).toBeGreaterThan(distance(parkedView, 600, 400));
});
it('fits what an energy view asks for, across and up', () => {
	const view = { ...energyView(false, false), span: [4, 4] as const };
	expect(distance(view, 400, 400)).toBe(distance(view, 800, 400));
	expect(distance(view, 200, 400)).toBeCloseTo(2 * distance(view, 400, 400));
	expect(distance(energyView(true, false), 400, 500)).toBeLessThan(
		distance(energyView(false, false), 400, 500)
	);
});
