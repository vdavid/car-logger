import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doorHinge, doors, ownerOf } from './doors.mjs';
import { concat } from './geometry.mjs';
import { areaOf, cutAlong, nearestDepth, openEdges, outline, ring, silhouette, turned, walls } from './solid.mjs';

/** A flat grid of `n` × `n` squares from corner `o` along `a` and `b`; it faces a × b. */
function sheet(o, a, b, n = 4) {
	const positions = [];
	const indices = [];
	const normal = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
	const length = Math.hypot(...normal);
	for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) positions.push(...o.map((v, k) => v + (a[k] * i + b[k] * j) / n));
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const at = j * (n + 1) + i;
			indices.push(at, at + 1, at + n + 2, at, at + n + 2, at + n + 1);
		}
	return {
		positions: Float32Array.from(positions),
		normals: Float32Array.from(positions, (_, k) => normal[k % 3] / length),
		indices: Uint32Array.from(indices)
	};
}
const area = ({ positions: p, indices }) => {
	let sum = 0;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => p.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3));
		const [u, w] = [b, c].map((q) => [0, 1, 2].map((k) => q[k] - a[k]));
		sum += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
	}
	return sum;
};
const front = { u: 0, v: 1, depth: 2, sign: 1 };
const square = sheet([0, 0, 0], [1, 0, 0], [0, 1, 0]);

test('an outline finds the shape, bridges a seam, and can be drawn in', () => {
	const halves = [sheet([0, 0, 0], [0.498, 0, 0], [0, 1, 0]), sheet([0.504, 0, 0], [0.496, 0, 0], [0, 1, 0])];
	const seen = silhouette(halves, front);
	const whole = outline(seen);
	assert.equal(whole.length, 4);
	assert.ok(Math.abs(areaOf(whole) - 1) < 0.02);
	assert.ok(Math.abs(areaOf(outline(seen, { inset: 0.1 })) - 0.64) < 0.02);
	assert.equal(nearestDepth(seen, 0.2, 0.2), 0);
});

test('cutting along a hollow outline keeps the whole area, and the normals', () => {
	const arrow = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.5, 0.35], [0.1, 0.9]];
	const { inside, outside } = cutAlong(square, arrow, front);
	assert.ok(Math.abs(area(inside) - areaOf(arrow)) < 1e-4);
	assert.ok(Math.abs(area(inside) + area(outside) - 1) < 1e-4);
	for (const mesh of [inside, outside]) for (let v = 2; v < mesh.normals.length; v += 3) assert.ok(mesh.normals[v] > 0.999);
});

test("a sheet's walls face away from it, an opening's face into it", () => {
	const middle = (mesh, v) => (mesh.positions[v] - 0.5) * mesh.normals[v] + (mesh.positions[v + 1] - 0.5) * mesh.normals[v + 1];
	const back = ([x, y, z]) => [x, y, z - 0.1];
	const rim = walls(openEdges(square), back);
	assert.equal(rim.indices.length / 3, 4 * 4 * 2);
	for (let v = 0; v < rim.positions.length; v += 3) assert.ok(middle(rim, v) > 0);
	const jamb = walls(ring([[0, 0], [1, 0], [1, 1], [0, 1]], front, ([x, y]) => [x, y, 0]), back);
	for (let v = 0; v < jamb.positions.length; v += 3) assert.ok(middle(jamb, v) < 0);
});

test('a door swings outward around its front edge', () => {
	for (const side of [1, -1]) {
		const panel = sheet([0.8 * side, 0.3, -0.1], [0, 0, 1], [0, 0.7, 0]);
		const { origin, hinge, openAngle } = doorHinge(panel, side);
		const free = turned([0.8 * side, 0.6, -0.1], origin, hinge, openAngle);
		assert.ok(free[0] * side > 1.5, `side ${side}: ${free}`);
		const edge = turned([0.75 * side, 0.6, 0.9], origin, hinge, openAngle);
		assert.ok(edge[2] <= 0.9 + 1e-6, 'the front edge stays out of the wing');
	}
});

test('lamps beside the tailgate, sills, and the small front pane stay on the car', () => {
	const box = (min, max) => ({ min, max });
	assert.equal(ownerOf('chrome', box([0.64, 1.17, -2.09], [0.68, 1.18, -2.04])), null);
	assert.equal(ownerOf('body', box([0.8, 0.19, -1.08], [0.85, 0.35, 1.02])), null);
	assert.equal(ownerOf('glass-front', box([0.66, 1, 0.76], [0.73, 1.26, 1.21])), null);
	assert.equal(ownerOf('body', box([-0.86, 0.27, -1.36], [-0.69, 1.15, -0.15])), 'door-rr');
	assert.equal(ownerOf('chrome', box([0.45, 0.98, -2.21], [0.61, 1, -2.19])), 'tailgate');
});

test('every part gets its panel, back, and opening, and opens outward or up', () => {
	const side = (s, z0, z1) => {
		const [from, along] = s > 0 ? [z1, z0 - z1] : [z0, z1 - z0];
		return [
			sheet([0.8 * s, 0.3, from], [0, 0, along], [0, 0.75, 0]),
			sheet([0.7 * s, 1.1, from], [0, 0, along], [0, 0.4, 0])
		];
	};
	const [fl, fr, rl, rr] = [side(1, -0.15, 0.95), side(-1, -0.15, 0.95), side(1, -1.3, -0.17), side(-1, -1.3, -0.17)];
	const frame = (s) => sheet([0.72 * s, 1, s > 0 ? 0.77 : -1.3], [0, 0, -2.07 * s], [0, 0.5, 0]);
	const parts = new Map([
		['body', concat([fl[0], fr[0], rl[0], rr[0], sheet([0.6, 0.65, -2.1], [-1.2, 0, 0], [0, 0.5, 0]), sheet([-0.6, 0.9, 2.1], [1.2, 0, 0], [0, 0.1, -0.8])])],
		['glass-front', concat([fl[1], fr[1]])],
		['glass-rear', concat([rl[1], rr[1]])],
		['trim', concat([frame(1), frame(-1), sheet([0.6, 1.15, -2.1], [-1.2, 0, 0], [0, 0.3, 0.2])])],
		['interior', concat([sheet([0.7, 0.3, -2], [0, 0, 3.2], [0, 1.2, 0]), sheet([-0.7, 0.3, 1.2], [0, 0, -3.2], [0, 1.2, 0]), sheet([0.7, 0.3, -2], [-1.4, 0, 0], [0, 0, 3.2])])]
	]);
	const { fixed, open } = doors(parts);
	assert.equal(open.length, 6);
	for (const { name, origin, hinge, openAngle, meshes } of open) {
		assert.ok(meshes.has(`body-${name}`) && meshes.has(`inner-${name}`) && fixed.has(`opening-${name}`), name);
		assert.ok(Math.abs(Math.hypot(...hinge) - 1) < 1e-9);
		const { positions } = meshes.get(`body-${name}`);
		let free = origin;
		const away = (p) => Math.hypot(...p.map((value, k) => value - origin[k]));
		for (let v = 0; v < positions.length; v += 3) {
			const p = [...positions.subarray(v, v + 3)];
			if (away(p) > away(free)) free = p;
		}
		const after = turned(free, origin, hinge, openAngle);
		if (name.startsWith('door')) assert.ok(Math.abs(after[0]) > Math.abs(free[0]) + 0.7, name);
		else assert.ok(after[1] > free[1] + 0.3, name);
	}
	assert.ok(!fixed.has('body'));
});
