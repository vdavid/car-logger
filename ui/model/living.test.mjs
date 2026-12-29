import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lampPatches, lamps, paneEdge, paneTravel, shortLamps } from './living.mjs';
import { turned } from './solid.mjs';

/** A grid through `f(u, v)`, facing whichever way. */
function sheet(f, n = 12) {
	const positions = [];
	const indices = [];
	for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) positions.push(...f(i / n, j / n));
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const at = j * (n + 1) + i;
			indices.push(at, at + 1, at + n + 2, at, at + n + 2, at + n + 1);
		}
	return { positions: Float32Array.from(positions), normals: Float32Array.from(positions, (_, k) => (k % 3 === 2 ? 1 : 0)), indices: Uint32Array.from(indices) };
}

test('a pane slides along its own curve until it is under its slot', () => {
	for (const side of [1, -1]) {
		const radius = 3;
		const pane = sheet((u, v) => {
			const angle = 0.2 + v * 0.15;
			return [side * (0.7 - radius * (Math.cos(0.2) - Math.cos(angle))), 1.05 + radius * (Math.sin(angle) - Math.sin(0.2)), u * 0.8];
		});
		const { origin, hinge, openAngle } = paneTravel(pane, side);
		assert.ok(Math.abs(openAngle - 0.15) < 0.02, `${openAngle}`);
		const middle = [side * (0.7 - radius * Math.cos(0.2)), 1.05 - radius * Math.sin(0.2)];
		assert.ok(Math.hypot(origin[0] - middle[0], origin[1] - middle[1]) < 0.05);
		for (let v = 0; v < pane.positions.length; v += 3)
			assert.ok(turned([...pane.positions.subarray(v, v + 3)], origin, hinge, openAngle)[1] < 1.06);
	}
});

test("a pane's edge runs along its top and faces outward", () => {
	for (const side of [1, -1]) {
		const { positions, normals } = paneEdge(sheet((u, v) => [0.7 * side, 1 + v * (0.5 - 0.4 * u), u]), side);
		assert.ok(positions.length);
		for (let v = 0; v < positions.length; v += 3) {
			assert.ok(normals[v] * side > 0.5);
			assert.ok(Math.abs(positions[v + 1] - (1.5 - 0.4 * positions[v + 2])) < 0.012);
		}
	}
});

test('every lamp gets a patch on its surface that shines outward, mirrored for both sides', () => {
	const wall = (z) => sheet((u, v) => [u * 2 - 1, v * 2, z]);
	const pieces = lamps.map(({ on, sign }) => ({ label: on.source.replace(/[$()]/g, '').split('|')[0], mesh: wall(sign * 2) }));
	const patches = lampPatches(pieces);
	assert.equal(patches.length, lamps.reduce((sum, { both }) => sum + (both ? 2 : 1), 0));
	const middle = (wanted) => {
		const { positions } = patches.find(({ name }) => name === wanted).mesh;
		return positions.filter((_, k) => k % 3 === 0).reduce((sum, x) => sum + x, 0);
	};
	assert.ok(middle('lamp-fog-rear-l') > 0 && middle('lamp-reverse-r') < 0, 'one rear fog lamp on the left, one reversing light on the right');
	assert.equal(patches.filter(({ name }) => /fog-rear|reverse/.test(name)).length, 2);
	for (const { name, mesh } of patches) {
		const sign = mesh.normals[2];
		assert.ok([...mesh.positions].every(Number.isFinite), name);
		const [a, b, c] = [0, 1, 2].map((k) => mesh.positions.subarray(mesh.indices[k] * 3, mesh.indices[k] * 3 + 3));
		const facing = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
		assert.ok(facing * sign > 0, name);
		assert.ok(Math.abs(mesh.positions[2]) > 2, name);
	}
});

test('the upright lamps end where the black slot starts', () => {
	const out = shortLamps([
		{ label: 'clearglass / FrontGabaritGlass', part: 'lens', mesh: sheet((u, v) => [u * 0.06 + 0.73, 0.28 + v * 0.25, 2]) },
		{ label: 'orangeglass / Lamp02', part: 'lens', mesh: sheet((u, v) => [u, v, 0]) }
	]);
	assert.deepEqual(out.map(({ part }) => part), ['lens', 'trim']);
});
