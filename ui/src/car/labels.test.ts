import { expect, it } from 'vitest';
import { placeLabels } from './labels';

it('leaves out what is outside the picture', () => {
	expect(placeLabels([{ text: 'Fuel', x: -5, y: 50, side: 1 }], 400, 400)).toEqual([]);
});
it('keeps names inside the picture, and off each other', () => {
	const anchors = ['Inverter', 'Motor', 'Generator'].map((text, i) => ({
		text,
		x: 380,
		y: 100 + i * 4,
		side: 1
	}));
	const labels = placeLabels(anchors, 400, 400);
	expect(labels).toHaveLength(3);
	for (const { atX } of labels) expect(atX).toBeLessThan(370);
	const heights = labels.map(({ atY }) => atY);
	expect(heights[1] - heights[0]).toBeGreaterThanOrEqual(26);
	expect(heights[2] - heights[1]).toBeGreaterThanOrEqual(26);
});
