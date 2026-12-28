import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds, transform } from './geometry.mjs';
import { rims } from './rims.mjs';

/** A source rim: only its box matters. */
const rim = (label, x, z) => ({
	label: `rim / ${label}`,
	mesh: {
		positions: Float32Array.from([x, 0.1, z - 0.26, x, 0.62, z, x * 0.8, 0.36, z + 0.26]),
		normals: new Float32Array(9),
		indices: Uint32Array.from([0, 1, 2])
	}
});
const other = { label: 'tire / Tire', mesh: rim('', 0.8, 1.4).mesh };
const { pieces, repeated } = rims([rim('Rim', 0.86, 1.4), rim('Rim1', -0.86, -1.4), rim('RimBolts', 0.8, 1.4), other]);

test("the source's rims go, the rest stays", () => assert.deepEqual(pieces, [other]));

test('both seasons have silver, on every wheel', () => {
	const names = repeated.flatMap(({ name, places }) => places.map((place) => `${name}-${place.name}`));
	for (const name of ['rim-summer-fl', 'rim-summer-rr', 'rim-winter-fl', 'rim-winter-rr']) assert.ok(names.includes(name));
});

test('a rim fills the old one, and faces away from the car on both sides', () => {
	for (const { name, mesh, places } of repeated.filter((r) => r.part === 'rim'))
		for (const { matrix } of places) {
			const placed = transform(mesh, matrix);
			const { min, max } = bounds([placed]);
			assert.ok(Math.abs(max[1] - min[1] - 0.52) < 0.005, name);
			assert.ok(Math.abs((max[1] + min[1]) / 2 - 0.36) < 0.005, name);
			const side = Math.sign(matrix[12]);
			let sum = 0;
			for (let v = 0; v < placed.normals.length; v += 3) sum += placed.normals[v] * side;
			assert.ok(sum > 0, name);
		}
});
