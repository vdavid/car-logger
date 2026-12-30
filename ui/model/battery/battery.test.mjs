import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';

const file = join(import.meta.dirname, 'battery.glb');
await MeshoptDecoder.ready;
const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file)).getRoot();
const nodes = new Map(root.listNodes().map((node) => [node.getName(), node]));
const size = (name) => {
	const { min, max } = getBounds(nodes.get(name));
	return min.map((low, k) => (max[k] - low) * 1000);
};
const near = (value, wanted, off) => assert.ok(Math.abs(value - wanted) <= off, `${value} is not ${wanted} +- ${off}`);

test('eight blocks hold seven cells each, all of one shape', () => {
	const shapes = new Set();
	for (let block = 1; block <= 8; block++) {
		const cells = nodes.get(`block-${block}`).listChildren().filter((child) => child.getName().startsWith('cell-'));
		assert.deepEqual(cells.map((cell) => cell.getName()).sort(), [1, 2, 3, 4, 5, 6, 7].map((k) => `cell-${block}-${k}`));
		for (const cell of cells) shapes.add(cell.getMesh());
	}
	assert.equal(shapes.size, 1);
	assert.equal([...shapes][0].listPrimitives().length, 1, 'one material, so a cell takes one color');
});

test('the parts that the app shows and hides are there', () => {
	const wanted = 'case case-top case-front case-sides case-side-left case-side-right case-base frame busbars busbar-lid wiring ecu relays service-plug service-plug-handle air-channels ducts';
	for (const name of wanted.split(' ')) assert.ok(nodes.has(name), name);
	const { blocks, blocksAssumed } = nodes.get('battery').getExtras();
	assert.equal(blocksAssumed, true, 'nobody published which block is where');
	assert.equal(new Set(Object.values(blocks).map(({ stack, place }) => stack + place)).size, 8);
});

test('it has the published sizes', () => {
	const [across, up, along] = size('case-sides');
	near(across, 220, 3);
	near(along, 830, 6);
	const base = getBounds(nodes.get('case-base')).min[1] * 1000;
	near(getBounds(nodes.get('case-top')).max[1] * 1000 - base, 370, 5);
	assert.ok(up < 370);
	const cell = size('cell-1-1');
	near(cell[0], 111, 0.5);
	near(cell[2], 14, 0.2);
});

test('it stays light enough for a phone', () => {
	assert.ok(statSync(file).size < 400 * 1024);
	const triangles = root.listNodes().flatMap((node) => node.getMesh()?.listPrimitives() ?? []).reduce((sum, primitive) => sum + primitive.getIndices().getCount() / 3, 0);
	assert.ok(triangles < 60_000, `${triangles}`);
});
