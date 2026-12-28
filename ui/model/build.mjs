/**
 * Turns a source car GLB into the small one the web app loads. Usage in CLAUDE.md.
 *
 *   node build.mjs --inspect <in.glb|in.obj>
 *   node build.mjs [--closed] [--yaw <degrees>] [--original] [--uncredited] <in.glb|in.obj> <out.glb>
 */
import { statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { bounds, concat, smoothNormals, splitByPiece, transform, weld } from './geometry.mjs';
import { doors, setLooser } from './doors.mjs';
import { facelift } from './facelift.mjs';
import { readObj } from './obj.mjs';
import { bPillarZ, budgetBytes, carLengthM, credit, maxErrorMm, ownRimErrorMm, rules } from './parts.mjs';
import { rims } from './rims.mjs';
import { moved } from './solid.mjs';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { inspect: { type: 'boolean' }, closed: { type: 'boolean' }, original: { type: 'boolean' }, uncredited: { type: 'boolean' }, yaw: { type: 'string', default: '0' } }
});
const [input, output] = positionals;
if (!input || (!output && !values.inspect)) {
	console.error('Usage: node build.mjs --inspect <in> | node build.mjs [--yaw 90] <in.glb|in.obj> <out.glb>');
	process.exit(2);
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
	'meshopt.decoder': MeshoptDecoder,
	'meshopt.encoder': MeshoptEncoder
});

const splitters = {
	wheels:
		(part) =>
		([x, , z]) =>
			`${part}-${z > 0 ? 'f' : 'r'}${x > 0 ? 'l' : 'r'}`,
	glass:
		(part) =>
		([, , z]) =>
			`${part}-${z > bPillarZ ? 'front' : 'rear'}`,
	ends:
		(part) =>
		([, , z]) =>
			`${part}-${z > 0 ? 'front' : 'rear'}`
};

const pieces = input.endsWith('.obj') ? await readObj(input) : readPieces(await io.read(input));
if (values.inspect) inspect(pieces);
else await build(pieces);

/** Every primitive in world space, with the material and node it came from. */
function readPieces(document) {
	const found = [];
	for (const node of document.getRoot().listNodes()) {
		const mesh = node.getMesh();
		if (!mesh) continue;
		for (const primitive of mesh.listPrimitives()) {
			if (primitive.getMode() !== 4) continue;
			const position = primitive.getAttribute('POSITION');
			const positions = new Float32Array(position.getCount() * 3);
			for (let v = 0, el = []; v < position.getCount(); v++) positions.set(position.getElement(v, el), v * 3);
			const indices = primitive.getIndices()
				? Uint32Array.from(primitive.getIndices().getArray())
				: Uint32Array.from({ length: position.getCount() }, (_, k) => k);
			const normal = primitive.getAttribute('NORMAL');
			let normals;
			if (normal) {
				normals = new Float32Array(positions.length);
				for (let v = 0, el = []; v < normal.getCount(); v++) normals.set(normal.getElement(v, el), v * 3);
			} else normals = smoothNormals(positions, indices);
			found.push({
				material: primitive.getMaterial()?.getName() || '(none)',
				node: node.getName() || mesh.getName() || '(unnamed)',
				mesh: transform({ positions, normals, indices }, node.getWorldMatrix())
			});
		}
	}
	return found;
}

function inspect(found) {
	const byMaterial = Map.groupBy(found, (p) => p.material);
	for (const [material, list] of byMaterial) {
		const { min, max } = bounds(list.map((p) => p.mesh));
		const faces = list.reduce((sum, p) => sum + p.mesh.indices.length / 3, 0);
		const box = min.map((lo, k) => `${'xyz'[k]} ${lo.toFixed(2)}..${max[k].toFixed(2)}`).join(', ');
		const nodes = [...new Set(list.map((p) => p.node))];
		console.log(`${material}: ${faces.toLocaleString('en')} faces; ${box}`);
		console.log(`  nodes: ${nodes.slice(0, 8).join(', ')}${nodes.length > 8 ? `, +${nodes.length - 8}` : ''}`);
	}
}

async function build(found) {
	const parts = new Map();
	const add = (name, mesh) => parts.set(name, [...(parts.get(name) ?? []), mesh]);
	const ruled = found.map((piece) => {
		const label = `${piece.material} / ${piece.node}`;
		return { ...piece, label, rule: rules.find((r) => r.match.test(label)) };
	});
	const unmatched = ruled.filter((p) => !p.rule).map((p) => p.label);
	if (unmatched.length) {
		console.error(`No rule in parts.mjs for:\n  ${unmatched.join('\n  ')}`);
		process.exit(1);
	}
	const kept = ruled.filter((p) => p.rule.part);
	const place = placement(kept);
	const placed = kept.map(({ rule, label, mesh }) => ({
		label,
		part: rule.part,
		split: rule.split,
		mesh: transform(mesh, place)
	}));
	const { pieces: changed, repeated } = values.original ? { pieces: placed, repeated: [] } : rims(facelift(placed));
	for (const { part, split, mesh } of changed) {
		if (mesh.indices.length === 0) continue;
		if (!split) add(part, mesh);
		else for (const [name, half] of splitByPiece(mesh, splitters[split](part))) add(name, half);
	}
	const document = new Document();
	const buffer = document.createBuffer();
	const scene = document.createScene('car');
	const write = (name, mesh) => {
		const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
		const primitive = document
			.createPrimitive()
			.setAttribute('POSITION', accessor('VEC3', mesh.positions))
			.setAttribute('NORMAL', accessor('VEC3', mesh.normals))
			.setIndices(accessor('SCALAR', mesh.indices));
		console.log(`${name.padEnd(22)} ${(mesh.indices.length / 3).toLocaleString('en').padStart(9)} faces`);
		return document.createMesh(name).addPrimitive(primitive);
	};
	const simplified = new Map(
		[...parts].map(([name, meshes]) => [name, simplify(weld(concat(meshes)), maxErrorMm[name.split('-')[0]])])
	);
	setLooser((mesh) => simplify(mesh, 3, ['LockBorder']));
	const { fixed, open } = values.closed ? { fixed: simplified, open: [] } : doors(simplified);
	const byName = ([a], [b]) => a.localeCompare(b);
	for (const [name, mesh] of [...fixed].sort(byName)) scene.addChild(document.createNode(name).setMesh(write(name, mesh)));
	for (const { name, origin, hinge, openAngle, meshes } of open) {
		const door = document.createNode(name).setTranslation(origin).setExtras({ hinge, openAngle });
		for (const [child, mesh] of [...meshes].sort(byName))
			door.addChild(document.createNode(child).setMesh(write(child, moved(mesh, (p) => p.map((value, k) => value - origin[k])))));
		scene.addChild(door);
	}
	for (const { name, mesh, places } of repeated) {
		const shared = write(name, simplify(weld(mesh), ownRimErrorMm));
		for (const place of places)
			scene.addChild(document.createNode(`${name}-${place.name}`).setMesh(shared).setMatrix(place.matrix));
	}
	if (!values.uncredited)
		document.getRoot().getAsset().extras = {
			...credit,
			changes: values.original ? 'simplified and recolored' : credit.changes
		};
	await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 10 }));
	await io.write(output, document);
	const { size } = statSync(output);
	console.log(`${output}: ${(size / 1024 / 1024).toFixed(2)} MB`);
	if (size > budgetBytes) {
		console.error(`Over the ${budgetBytes / 1024 / 1024} MB budget: loosen maxErrorMm in parts.mjs`);
		process.exit(1);
	}
}

/** Meters, wheels on y = 0, centered, front toward +z (so the car's left is +x). */
function placement(found) {
	const yaw = (Number(values.yaw) * Math.PI) / 180;
	const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
	const turn = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
	const { min, max } = bounds(found.map((p) => transform(p.mesh, turn)));
	const k = carLengthM / (max[2] - min[2]);
	const move = [-((min[0] + max[0]) / 2) * k, -min[1] * k, -((min[2] + max[2]) / 2) * k];
	return [...turn.slice(0, 12).map((v) => v * k), ...move, 1];
}

/** As few triangles as the allowed error permits; normals count too, so creases and reflections stay clean. */
function simplify(mesh, errorMm, flags = []) {
	const [indices] = MeshoptSimplifier.simplifyWithAttributes(
		mesh.indices,
		mesh.positions,
		3,
		mesh.normals,
		3,
		[0.02, 0.02, 0.02],
		null,
		0,
		errorMm / 1000,
		['ErrorAbsolute', ...flags]
	);
	return weld({ ...mesh, indices });
}
