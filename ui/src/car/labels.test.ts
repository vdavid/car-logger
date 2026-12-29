import { expect, it } from 'vitest';
import { fit, placeLabels, type Placed, type Wish } from './labels';

const wish = (x: number, y: number, more: Partial<Wish> = {}): Wish => ({
	x,
	y,
	half: 30,
	up: 10,
	down: 10,
	...more
});
const apart = (all: Placed<Wish>[]) =>
	all.every((a, i) =>
		all
			.slice(i + 1)
			.every(
				(b) =>
					Math.abs(a.atX - b.atX) >= a.half + b.half ||
					(a.atY <= b.atY ? a.atY + a.down <= b.atY - b.up : b.atY + b.down <= a.atY - a.up)
			)
	);

it('leaves out what is outside the picture', () => {
	expect(placeLabels([{ text: 'Fuel', x: -5, y: 50, side: 1 }], 400, 400)).toEqual([]);
});
it('leaves a text where it wants to be while there is room', () => {
	expect(fit([wish(100, 100)], 400, 400)[0]).toMatchObject({ atX: 100, atY: 100 });
});
it('keeps every text inside the picture, below the header, and off the others', () => {
	// The same places again and again, as while a finger turns the car.
	for (let turn = 0; turn < 60; turn++) {
		const wishes = Array.from({ length: 10 }, (_, i) =>
			wish(200 + 230 * Math.sin(turn / 9 + i), 150 + 170 * Math.cos(turn / 5 + i * 2), {
				half: 24 + i * 5,
				up: i % 3 ? 10 : 31
			})
		);
		const placed = fit(wishes, 400, 300, 44);
		expect(placed).toHaveLength(10);
		expect(apart(placed)).toBe(true);
		for (const { atX, atY, half, up, down } of placed) {
			expect(atX - half).toBeGreaterThan(0);
			expect(atX + half).toBeLessThan(400);
			expect(atY - up).toBeGreaterThan(44);
			expect(atY + down).toBeLessThan(300);
		}
	}
});
it('leaves out what has no room at all', () => {
	expect(fit([wish(50, 15), wish(50, 15)], 80, 30)).toHaveLength(1);
	expect(fit([wish(50, 15)], 40, 30)).toEqual([]);
});
it('draws a line from far away only, unless it always has one', () => {
	const to = { x: 100, y: 100, line: 'far' } as const;
	const [near, moved] = fit([wish(100, 100, { to }), wish(100, 100, { to, half: 60 })], 400, 400);
	expect(near.from).toBeUndefined();
	expect(moved.from).toBeUndefined();
	const crowd = fit(Array(9).fill(wish(100, 100, { to })), 400, 400);
	expect(crowd.at(-1)!.from).toEqual({ x: 100, y: 100 });
});
