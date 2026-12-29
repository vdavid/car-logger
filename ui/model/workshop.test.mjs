import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds } from './geometry.mjs';
import { box, can, hex, hose, lathe, prism } from './shapes.mjs';
import { flap, materials, valve, workshop } from './workshop.mjs';

const groups = workshop();
const all = new Map();
const add = (part) => {
	assert.ok(!all.has(part.name), `${part.name} is there twice`);
	all.set(part.name, part);
	part.parts?.forEach(add);
};
groups.forEach(({ parts }) => parts.forEach(add));
[flap, valve].forEach(add);
const placeOf = (name) => {
	const { at, looks } = all.get(name);
	const { min, max } = bounds(looks.map(([, mesh]) => mesh));
	return { min: min.map((v, k) => v + at[k]), max: max.map((v, k) => v + at[k]), at };
};

/** By the guides' names. Wheels, the engine's lower cover, wipers, lamps, dashboard, hood, body, and windshield are nodes of the car itself. */
const needed = `jack-point-front jack-point-rear jack-point-fl jack-point-fr jack-point-rl jack-point-rr under-cover-flap drain-plug oil-filter
	transaxle-fill-plug transaxle-drain-plug inverter-coolant-drain-plug radiator-drain-cock exhaust oil-dipstick oil-filler-cap engine-coolant-tank
	inverter-coolant-tank brake-fluid-tank air-filter-box air-filter engine engine-cover ignition-coil spark-plug inverter orange-cables transaxle radiator
	radiator-hoses cowl-cover cowl-brace cowl-tray wiper-motor wheel-nuts wheel-hub tire-valve brake-disc-front brake-disc-rear brake-caliper-front
	brake-caliper-rear brake-bracket-rear brake-pads-front brake-pads-rear brake-slide-pins-rear glove-box cabin-filter-cover cabin-air-filter battery-vent
	hybrid-battery air-vents brake-pedal parking-brake-pedal battery-12v battery-12v-minus boot-side-box-right`.split(/\s+/);

test('every part that a guide points at is there, whole, and in a known color', () => {
	for (const name of needed) assert.ok(all.has(name), name);
	for (const [name, { looks }] of all)
		for (const [material, mesh] of looks) {
			assert.ok(materials[material], `${name}: ${material}`);
			assert.ok(mesh.indices.length > 0, name);
			assert.ok([...mesh.positions, ...mesh.normals].every(Number.isFinite), name);
		}
});

test('the shapes are closed solids that face outward', () => {
	const solids = { box: box([1, 2, 3], 0.1), can: can(1, 2), hex: hex(1, 1), lathe: lathe([[0, 0], [1, 0], [0.5, 1], [0, 1]]), prism: prism([[0, 0], [1, 0], [1, 1], [0, 1]], 1), hose: hose([[0, 0, 0], [0, 1, 0], [1, 2, 0]], 0.1) };
	for (const [name, { positions: p, normals, indices }] of Object.entries(solids)) {
		let volume = 0;
		for (let t = 0; t < indices.length; t += 3) {
			const [a, b, c] = [0, 1, 2].map((k) => [...p.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3)]);
			const n = [0, 1, 2].map((k) => normals[indices[t] * 3 + k]);
			const cross = [0, 1, 2].map((k) => (b[(k + 1) % 3] - a[(k + 1) % 3]) * (c[(k + 2) % 3] - a[(k + 2) % 3]) - (b[(k + 2) % 3] - a[(k + 2) % 3]) * (c[(k + 1) % 3] - a[(k + 1) % 3]));
			assert.ok(cross.reduce((sum, v, k) => sum + v * n[k], 0) > -1e-9, `${name} has a face turned in`);
			volume += a.reduce((sum, v, k) => sum + v * cross[k], 0) / 6;
		}
		assert.ok(volume > 0.01, `${name}: ${volume}`);
	}
	// A box has a volume to compare with; its edges are rounded.
	assert.deepEqual(bounds([solids.box]).max.map((v) => +v.toFixed(3)), [0.5, 1, 1.5]);
});

test("the three look-alike plugs are apart, and the transaxle's two face sideways, the inverter's down", () => {
	const [fill, drain, coolant] = ['transaxle-fill-plug', 'transaxle-drain-plug', 'inverter-coolant-drain-plug'].map((name) => ({ ...placeOf(name), part: all.get(name) }));
	const apart = (a, b) => Math.hypot(...a.at.map((v, k) => v - b.at[k]));
	assert.ok(apart(fill, drain) > 0.08 && apart(drain, coolant) > 0.15 && apart(fill, coolant) > 0.15);
	assert.ok(fill.at[1] > drain.at[1] + 0.05, 'the fill plug is the higher one');
	// Unscrewed, they come out the way they face.
	assert.ok(fill.part.out[0] < 0 && drain.part.out[0] < 0 && coolant.part.out[1] < 0);
	for (const { part } of [fill, drain, coolant]) assert.ok(part.tells, 'each says how to tell it');
	assert.notDeepEqual(fill.part.looks[0][0], coolant.part.looks[0][0]);
	assert.ok(coolant.part.approximate);
});

test('the rear axle beam is no jack point, and lies well ahead of the real one', () => {
	const [beam, rear] = [placeOf('rear-axle-beam'), placeOf('jack-point-rear')];
	assert.ok(all.get('rear-axle-beam').notForLifting);
	assert.ok(rear.max[2] < all.get('rear-axle-beam').at[2] - 0.3);
	const colors = (name) => all.get(name).looks.map(([look]) => look);
	for (const name of [...all.keys()].filter((one) => one.startsWith('jack-point'))) assert.ok(colors(name).includes('yellow'), name);
	assert.ok(!colors('rear-axle-beam').includes('yellow'));
	assert.ok(beam.max[0] > 0.5);
});

test('the bay stays under the closed hood and inside of the wheels', () => {
	for (const name of ['workshop-bay', 'workshop-cowl'])
		for (const { name: part } of groups.find((group) => group.name === name).parts) {
			const { min, max } = placeOf(part);
			assert.ok(min[1] > 0.17 && max[1] < 1.06, `${part}: ${min[1]} to ${max[1]}`);
			assert.ok(Math.max(-min[0], max[0]) < 0.67, part);
			assert.ok(max[2] < 2.13, part);
		}
});
