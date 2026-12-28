import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clip, splitByPiece, transform, warp, weld } from './geometry.mjs';

const triangle = (x) => [x, 0, 0, x + 1, 0, 0, x, 1, 0];
const up = Array(6).fill([0, 0, 1]).flat();
const two = {
	positions: Float32Array.from([...triangle(-5), ...triangle(5)]),
	normals: Float32Array.from(up),
	indices: Uint32Array.from([0, 1, 2, 3, 4, 5])
};

test('splits by connected piece, never through one', () => {
	const halves = splitByPiece(two, ([x]) => (x > 0 ? 'left' : 'right'));
	assert.deepEqual([...halves.keys()].sort(), ['left', 'right']);
	assert.deepEqual([...halves.get('left').indices], [3, 4, 5]);
});

test('a mirrored node keeps its triangles and normals facing out', () => {
	const mirrored = transform(two, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
	assert.deepEqual([...mirrored.indices.slice(0, 3)], [0, 2, 1]);
	assert.deepEqual([...mirrored.normals.slice(0, 3)].map((n) => n + 0), [0, 0, 1]);
});

test('a turn rotates normals with the surface', () => {
	const turned = transform(two, [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
	assert.deepEqual([...turned.normals.slice(0, 3)].map((n) => Math.round(n) + 0), [1, 0, 0]);
});

test('weld drops unused vertices and empty triangles', () => {
	const mesh = weld({ ...two, indices: Uint32Array.from([0, 1, 2, 3, 3, 4]) });
	assert.equal(mesh.positions.length, 9);
	assert.equal(mesh.indices.length, 3);
});

test('clip cuts through triangles and keeps the whole area', () => {
	const area = ({ positions: p, indices }) => {
		let sum = 0;
		for (let t = 0; t < indices.length; t += 3) {
			const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map((v) => [p[v * 3], p[v * 3 + 1]]);
			sum += ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
		}
		return sum;
	};
	const { inside, outside } = clip(two, [[1, 0, 0, 5.5], [-1, 0, 0, 0]]);
	assert.ok(Math.abs(area(inside) - 0.375) < 1e-6);
	assert.ok(Math.abs(area(inside) + area(outside) - 1) < 1e-6);
});

test('warp turns normals with the surface it bends', () => {
	const tilted = warp(two, ([x, y, z]) => [x, y, z + x]);
	const [nx, , nz] = tilted.normals;
	assert.ok(Math.abs(nx + Math.SQRT1_2) < 1e-3 && Math.abs(nz - Math.SQRT1_2) < 1e-3);
});
