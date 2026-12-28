import { expect, it } from 'vitest';
import { distance, drivingView, ease, nearestTurn, parkedView, turned } from './camera';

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
it('takes the short way back after a few turns', () => {
	const spun = turned(parkedView, -2000, 0);
	expect(
		Math.abs(nearestTurn(spun.azimuth, drivingView).azimuth - spun.azimuth)
	).toBeLessThanOrEqual(Math.PI);
});
it('never goes under the ground', () => {
	expect(turned(parkedView, 0, -5000).elevation).toBeGreaterThan(0);
});
it('stands further back in a narrow box', () => {
	expect(distance(parkedView, 300, 400)).toBeGreaterThan(distance(parkedView, 600, 400));
});
