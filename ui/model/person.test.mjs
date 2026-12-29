import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belt, person, skin } from './person.mjs';

test('the figure is closed and faces outward', () => {
	const { positions, normals, indices } = person(0.03);
	const edges = new Map();
	let volume = 0;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => [...positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3)]);
		volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
		for (let k = 0; k < 3; k++) {
			const key = [indices[t + k], indices[t + ((k + 1) % 3)]].sort((x, y) => x - y).join();
			edges.set(key, (edges.get(key) ?? 0) + 1);
		}
	}
	assert.ok([...edges.values()].every((n) => n % 2 === 0), 'no hole');
	assert.ok(volume > 0.04 && volume < 0.1, `${volume} m³`);
	assert.equal(positions.length, normals.length);
});

test('a worn belt lies on the body, a loose one hangs beside it, place by place', () => {
	const { worn, loose } = belt();
	assert.equal(worn.length, loose.length);
	for (const [x, y, z] of worn.slice(6)) assert.ok(skin([x, y, z]) > 0.003 && skin([x, y, z]) < 0.05, `${[x, y, z]}`);
	for (const [x, y, z] of loose) assert.ok(skin([x, y, z]) > 0, `${[x, y, z]}`);
	assert.deepEqual(worn[0].slice(0, 3), loose[0].slice(0, 3));
});
