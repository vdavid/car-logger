import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boxThing, searchMany, searchOne } from './fits.mjs';
import { withTape } from './measures.mjs';
import { boxPoints, clearance, placed, spin, toBox } from './packing.mjs';
import { readThing, writeRoom } from './room-mesh.mjs';
import { setups } from './space.mjs';

const m = withTape({});
const cell = 0.03;
/** Length, width, and height in meters. */
const ask = (folded, [length, width, height], seats = {}) => searchOne({ folded: setups[folded], ...seats }, boxThing([width, height, length], 'box'), { m, cell });

test('what surely fits, surely fits, and lies in free room', () => {
	const { answer, tried, inside } = ask('five', [0.6, 0.4, 0.3]);
	assert.equal(answer, 'yes');
	assert.ok(clearance(inside.nominal, boxPoints([0.2, 0.15, 0.3], 0.02), tried.tight.pose) >= 0);
	assert.ok(tried.tight.way.length > 5, 'it comes in from outside');
});

test('what is too long, too wide, or too high is refused', () => {
	assert.equal(ask('two', [3.6, 0.1, 0.1]).answer, 'no');
	assert.equal(ask('two', [1.2, 1.2, 0.9]).answer, 'no');
	assert.equal(ask('five', [1.5, 0.8, 0.4]).answer, 'no');
});

test('a sheet that only just passes is too close to call, and a measured car decides it', () => {
	const board = [1.62, 0.8, 0.4];
	assert.equal(ask('two', board).answer, 'close');
	const known = Object.fromEntries(Object.entries(m).map(([name, one]) => [name, { ...one, error: 0.002 }]));
	const { answer } = searchOne({ folded: setups.two }, boxThing([0.8, 0.4, 1.62], 'box'), { m: known });
	assert.equal(answer, 'yes');
});

test('an open tailgate lets long things stick out', () => {
	assert.equal(ask('five', [1.6, 0.6, 0.2]).answer, 'no');
	assert.equal(ask('five', [1.6, 0.6, 0.2], { tailgate: 'open' }).answer, 'yes');
});

test('several boxes never overlap', () => {
	const things = [1, 2, 3].map((n) => boxThing([0.4, 0.4, 0.6], `${n}`));
	const { answer, done } = searchMany({ folded: setups.two }, things, { m, cell });
	assert.equal(answer, 'yes');
	for (const a of done)
		for (const b of done) {
			if (a === b) continue;
			const inside = toBox(b, things[b.k].half);
			const points = things[a.k].fine;
			for (let n = 0; n < points.length; n += 3) assert.ok(inside(...placed(a, points.subarray(n, n + 3))) > -0.003);
		}
});

test('the distance to a turned box', () => {
	const at = toBox({ q: spin([0, 1, 0], Math.PI / 2), t: [1, 0, 0] }, [0.1, 0.2, 0.5]);
	assert.ok(Math.abs(at(1.7, 0, 0) - 0.2) < 1e-9);
	assert.ok(Math.abs(at(1, 0, 0) + 0.1) < 1e-9);
});

test('a written room reads back at its real size, and exit codes tell the answer', async () => {
	const folder = mkdtempSync(join(tmpdir(), 'fits-test-'));
	try {
		const { liters } = await writeRoom(join(folder, 'room.stl'), { folded: setups.five });
		assert.ok(liters > 700 && liters < 950, `${liters}`);
		const { size } = await readThing(join(folder, 'room.stl'), 'm');
		assert.ok(size[2] > 0.9 && size[2] < 1.3, `${size}`);
		await assert.rejects(readThing(join(folder, 'room.stl'), 'mm'), /--unit/);
	} finally {
		rmSync(folder, { recursive: true });
	}
	const run = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, 'fits.mjs'), '--no-picture', ...args]).status;
	assert.equal(run('--seats', 'five', '40x30x20'), 0);
	assert.equal(run('--seats', 'seven', '200x100x50'), 1);
	assert.equal(run('nonsense'), 3);
});
