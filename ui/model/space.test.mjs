import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measures, table, withTape } from './measures.mjs';
import { seats } from './seats.mjs';
import { seatShape, setups, sillZ, solids, volumes } from './space.mjs';
import { roomMesh, volumeOf } from './room-mesh.mjs';
import { turned } from './solid.mjs';

const m = withTape({});
const near = (list, x, y, z) => Math.min(...list.map(({ at }) => at(x, y, z)));
/** How far the way is free from a point, in a direction. */
function free(list, [x, y, z], [dx, dy, dz]) {
	let d = 0;
	while (d < 4 && near(list, x + dx * d, y + dy * d, z + dz * d) > 0) d += 0.001;
	return d;
}
const close = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)} instead of ${b}`);

test('the room has the published sizes', () => {
	const two = solids({ folded: setups.two }, m);
	const five = solids({ folded: setups.five }, m);
	const seven = solids({ folded: setups.seven }, m);
	const y = 0.71;
	const start = [0.2, y, sillZ + 0.1];
	close(free(seven, start, [0, 0, 1]) + 0.1, 0.375, 0.015, 'length with seven seats');
	close(free(five, [0.2, 0.72, sillZ + 0.1], [0, 0, 1]) + 0.1, 0.985, 0.02, 'length with five seats');
	close(free(two, [-0.3, 0.75, sillZ + 0.1], [0, 0, 1]) + 0.1, 1.83, 0.02, 'length with two seats');
	const across = (z, h) => free(two, [0, h, z], [1, 0, 0]) + free(two, [0, h, z], [-1, 0, 0]);
	close(across(sillZ + 0.7, 0.8), 0.995, 0.01, 'between the arches');
	close(across(sillZ + 0.32, 0.8), 1.58, 0.06, 'behind the arches');
	close(across(-0.7, 0.95), 1.52, 0.01, 'between the doors');
	const roof = two.filter(({ name }) => /roof/.test(name));
	close(free(roof, [0, 0.7, sillZ + 0.2], [0, 1, 0]), 0.73, 0.02, 'height at the back');
	close(free(roof, [0, 0.715, sillZ + 0.6], [0, 1, 0]), 0.775, 0.02, 'height with the third row folded');
	const gate = solids({ folded: setups.two, tailgate: 'open' }, m).filter(({ name }) => name.startsWith('opening'));
	close(free(gate, [0, 1.05, sillZ + 0.02], [1, 0, 0]) * 2, 1.105, 0.02, "the opening's width");
});

test('the volumes come near the published ones', () => {
	for (const [name, liters, by] of [['seven', 232, 0.1], ['five', 784, 0.05], ['two', 1750, 0.05]])
		assert.ok(Math.abs(volumes({ folded: setups[name] }, m).bricks / liters - 1) < by, name);
});

test('folded seats lie level with the boot floor and end where they should, upright ones stand where they should', () => {
	for (const { name, row, origin, base, back } of seats()) {
		const s = seatShape(row);
		const all = [];
		const upright = [];
		const p = back.mesh.positions;
		for (let v = 0; v < p.length; v += 3) {
			const here = [...p.subarray(v, v + 3)];
			const flat = turned(here, [0, 0, 0], back.extras.hinge, back.extras.openAngle);
			all.push([0, 1, 2].map((k) => flat[k] + back.extras.move[k] + back.origin[k] + origin[k]));
			upright.push(here.map((value, k) => value + back.origin[k] + origin[k]));
		}
		close(Math.max(...all.map(([, y]) => y)), measures.floorHeight.value + s.rise, 0.012, `${name} folded`);
		const rear = Math.min(...upright.filter(([, y]) => Math.abs(y - measures.floorHeight.value) < 0.08).map(([, , z]) => z));
		close(rear - sillZ, row === 2 ? measures.lengthFive.value : measures.lengthSeven.value, 0.03, `${name} upright`);
		assert.ok(base.mesh.indices.length > 0);
	}
});

test('the empty room is a closed mesh that faces outward, and holds what the volumes say', () => {
	const mesh = roomMesh({ folded: setups.two }, 0.04);
	const edges = new Map();
	for (let t = 0; t < mesh.indices.length; t += 3)
		for (let k = 0; k < 3; k++) {
			const [a, b] = [mesh.indices[t + k], mesh.indices[t + ((k + 1) % 3)]];
			edges.set(`${a}/${b}`, (edges.get(`${a}/${b}`) ?? 0) + 1);
		}
	for (const [key, count] of edges) assert.equal(edges.get(key.split('/').reverse().join('/')), count, 'a hole');
	const air = volumes({ folded: setups.two }).air / 1000 - measures.trayVolume.value;
	assert.ok(Math.abs(volumeOf(mesh) / air - 1) < 0.06, `${volumeOf(mesh)} m³ instead of ${air}`);
});

test("the tape's numbers replace the table's, and wrong ones are refused", () => {
	const taped = withTape({ archWidth: 101, openingHeight: null });
	assert.equal(taped.archWidth.value, 1.01);
	assert.equal(taped.archWidth.error, 0.005);
	assert.deepEqual(taped.openingHeight, table.openingHeight);
	assert.throws(() => withTape({ archWidth: 1.01 }), /centimeters/);
	assert.throws(() => withTape({ archWidht: 101 }), /no measure called/);
});
