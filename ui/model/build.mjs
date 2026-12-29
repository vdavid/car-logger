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
import { bounds, clip, concat, smoothNormals, splitByPiece, transform, weld } from './geometry.mjs';
import { doors, setLooser } from './doors.mjs';
import { facelift } from './facelift.mjs';
import { fogLens, lampPatches, paneEdge, paneTravel, plateLamps, shortLamps, wipers } from './living.mjs';
import { readObj } from './obj.mjs';
import { belt, person } from './person.mjs';
import { bPillarZ, budgetBytes, carLengthM, credit, maxErrorMm, ownRimErrorMm, rules } from './parts.mjs';
import { rims } from './rims.mjs';
import { bootTrim, seats, withoutBench, withoutTub } from './seats.mjs';
import { box, put } from './shapes.mjs';
import { moved } from './solid.mjs';
import { flap, flapHole, materials, valve, workshop } from './workshop.mjs';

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
	const { pieces: changed, repeated } = values.original ? { pieces: placed, repeated: [] } : rims(shortLamps(facelift(placed)));
	const living = !values.closed && !values.original;
	const lamps = living ? lampPatches(changed) : [];
	const redFilm = living ? fogLens(changed) : null;
	const { rest, found: swinging } = living ? wipers(changed) : { rest: changed, found: [] };
	for (const { part, split, mesh } of rest) {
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
		if (mesh.uvs) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', mesh.uvs));
		console.log(`${name.padEnd(22)} ${(mesh.indices.length / 3).toLocaleString('en').padStart(9)} faces`);
		return document.createMesh(name).addPrimitive(primitive);
	};
	const simplified = new Map(
		[...parts].map(([name, meshes]) => [name, simplify(weld(concat(meshes)), maxErrorMm[name.split('-')[0]])])
	);
	setLooser((mesh) => simplify(mesh, 3, ['LockBorder']));
	const { fixed, open } = values.closed ? { fixed: simplified, open: [] } : doors(simplified);
	if (living) {
		const { boot, sill } = bootTrim();
		fixed.set('interior', withoutBench(fixed.get('interior')));
		fixed.set('lining', weld(concat([withoutTub(fixed.get('lining')), boot])));
		// The flat sheet under the whole car: its front is the engine's cover, the rest hides what's under the cabin.
		const under = clip(fixed.get('trim'), [[0, 1, 0, 0.235], [1, 0, 0, 0.6], [-1, 0, 0, 0.6], [0, 0, -1, 1.95]]);
		const cover = clip(under.inside, [[0, 0, -1, -1.36], [0, 0, 1, 2.14]]);
		fixed.set('trim', concat([weld(under.outside), sill]));
		const [x0, x1, z0, z1] = flapHole;
		fixed.set('under-cover', weld(clip(cover.inside, [[-1, 0, 0, -x0], [1, 0, 0, x1], [0, 0, -1, -z0], [0, 0, 1, z1]]).outside));
		fixed.set('trim-floor', weld(cover.outside));
		fixed.set('lens-red', concat([fixed.get('lens-red'), redFilm]));
	}
	const byName = ([a], [b]) => a.localeCompare(b);
	// The guides point at a wheel, the dashboard, or the windshield as a whole, by a name of its own.
	const wheel = living ? wheelNodes(document, scene) : null;
	let tire;
	let cover;
	for (const [name, mesh] of [...fixed].sort(byName)) {
		const corner = /^tire-(..)$/.exec(name)?.[1];
		if (wheel && corner) {
			// The source's four tires are the same one, so it's in the file once, and mirrored on the right.
			tire ??= write('tire', moved(simplified.get('tire-fl'), (p) => p.map((value, k) => value - wheel.fl.center[k])));
			wheel[corner].node.addChild(document.createNode(name).setMesh(tire).setScale([corner[1] === 'l' ? 1 : -1, 1, 1]));
		}
		else if (living && name === 'interior') apart(name, mesh, 'dashboard', ({ max }) => max[2] > 1.2);
		else if (living && name === 'glass-front') apart(name, mesh, 'windshield', ({ min, max }) => min[0] < 0 && max[0] > 0, 'glass-windshield');
		else if (name === 'under-cover') scene.addChild((cover = document.createNode(name).setExtras({ out: [0, -0.4, 0] })).addChild(document.createNode(`trim-${name}`).setMesh(write(`trim-${name}`, mesh))));
		else scene.addChild(document.createNode(name).setMesh(write(name, mesh)));
	}
	/** Puts the sheets that `ours` picks into a node of their own, `<rule>-<part>` in it, so their material stays. */
	function apart(name, mesh, part, ours, child = `${name}-${part}`) {
		const sheets = [...splitByPiece(mesh, (_, id) => id).values()].map(weld);
		const { yes = [], no = [] } = Object.groupBy(sheets, (sheet) => (ours(bounds([sheet])) ? 'yes' : 'no'));
		if (!yes.length || !no.length) throw new Error(`${part}: found ${yes.length} sheets in ${name}, and ${no.length} others`);
		scene.addChild(document.createNode(name).setMesh(write(name, concat(no))));
		scene.addChild(document.createNode(part).addChild(document.createNode(child).setMesh(write(child, concat(yes)))));
	}
	const from = (mesh, origin) => moved(mesh, (p) => p.map((value, k) => value - origin[k]));
	const lampNode = ({ name, shape, mesh }, origin) => document.createNode(name).setExtras({ shape }).setMesh(write(name, from(mesh, origin)));
	for (const [end, name] of [[1, 'lamps-front'], [-1, 'lamps-rear']]) {
		const group = document.createNode(name);
		for (const lamp of lamps.filter(({ node, mesh }) => !node && mesh.positions[2] * end > 0)) group.addChild(lampNode(lamp, [0, 0, 0]));
		if (group.listChildren().length) scene.addChild(group);
	}
	const swings = ({ name, origin, hinge, openAngle, mesh }, parent) =>
		document
			.createNode(name)
			.setTranslation(origin.map((value, k) => value - parent[k]))
			.setExtras({ hinge, openAngle })
			.addChild(document.createNode(`trim-${name}`).setMesh(write(`trim-${name}`, simplify(weld(from(mesh, origin)), 1))));
	const onGate = ({ name }) => name === 'wiper-rear';
	for (const wiper of swinging.filter((one) => !onGate(one))) scene.addChild(swings(wiper, [0, 0, 0]));
	if (living) {
		const shared = new Map();
		const once = (name, mesh) => shared.get(mesh) ?? shared.set(mesh, write(name, mesh)).get(mesh);
		for (const { name, row, origin, extras, base, back, headrest } of seats()) {
			const part = (one, mesh) => document.createNode(one.name).setExtras(one.extras).setMesh(mesh);
			const hinged = document
				.createNode(back.name)
				.setTranslation(back.origin)
				.setExtras(back.extras)
				.addChild(document.createNode(back.child).setMesh(once(`interior-row${row}-back`, back.mesh)))
				.addChild(part(headrest, once(`interior-row${row}-headrest`, headrest.mesh)));
			scene.addChild(document.createNode(name).setTranslation(origin).setExtras(extras).addChild(part(base, once(`interior-row${row}-seat`, base.mesh))).addChild(hinged));
		}
	}
	// One person for all seats; the app puts copies where someone sits.
	if (living) scene.addChild(document.createNode('person').setExtras(belt()).setMesh(write('person', simplify(weld(person()), 1.2))));
	for (const { name, origin, hinge, openAngle, meshes } of open) {
		const door = document.createNode(name).setTranslation(origin).setExtras({ hinge, openAngle });
		for (const [child, mesh] of [...meshes].sort(byName)) {
			if (living && child.startsWith('glass') && name.startsWith('door')) {
				// The pane hangs in a node of its own, which slides it down.
				const travel = paneTravel(mesh, name.endsWith('l') ? 1 : -1);
				const node = document.createNode(name.replace('door', 'window'));
				node.setTranslation(travel.origin.map((value, k) => value - origin[k])).setExtras({ hinge: travel.hinge, openAngle: travel.openAngle });
				const edge = `edge-${node.getName()}`;
				for (const [part, sheet] of [[child, mesh], [edge, paneEdge(mesh, name.endsWith('l') ? 1 : -1)]])
					node.addChild(document.createNode(part).setMesh(write(part, from(sheet, travel.origin))));
				door.addChild(node);
			} else door.addChild(document.createNode(child).setMesh(write(child, from(mesh, origin))));
		}
		if (living && name === 'tailgate') {
			const mesh = concat(plateLamps.map((at) => put(box([0.045, 0.01, 0.014], 0.003), at.map((value, k) => value - origin[k]))));
			door.addChild(document.createNode('lamps-plate').addChild(document.createNode('lens-lamps-plate').setMesh(write('lens-lamps-plate', mesh))));
		}
		if (name === 'tailgate') for (const wiper of swinging.filter(onGate)) door.addChild(swings(wiper, origin));
		for (const lamp of lamps.filter(({ node }) => node === name)) door.addChild(lampNode(lamp, origin));
		scene.addChild(door);
	}
	for (const { name, mesh, places } of repeated) {
		const shared = write(name, simplify(weld(mesh), ownRimErrorMm));
		for (const place of places)
			if (wheel) {
				const matrix = place.matrix.map((value, k) => (k > 11 && k < 15 ? value - wheel[place.name].center[k - 12] : value));
				wheel[place.name].node.addChild(document.createNode(`${name}-${place.name}`).setMesh(shared).setMatrix(matrix));
			} else scene.addChild(document.createNode(`${name}-${place.name}`).setMesh(shared).setMatrix(place.matrix));
	}
	if (living) addWorkshop(document, buffer, scene, [[cover, flap, [0, 0, 0]], [wheel.fl.node, valve, wheel.fl.center]]);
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

/** One node per wheel at its middle, which takes the rim and the tire along. */
function wheelNodes(document, scene) {
	return Object.fromEntries(
		[['fl', 1, 1.422], ['fr', -1, 1.422], ['rl', 1, -1.46], ['rr', -1, -1.46]].map(([corner, side, z]) => {
			const center = [0.7445 * side, 0.3415, z];
			const node = document.createNode(`wheel-${corner}`).setTranslation(center).setExtras({ out: [0.35 * side, 0, 0] });
			scene.addChild(node);
			return [corner, { node, center }];
		})
	);
}

/** The guides' parts, with their colors in the file. Each part is a node at its own place, and each group one above them. `always`
 * are parts of the car itself: `[parent, part, the parent's place]`. */
function addWorkshop(document, buffer, scene, always) {
	const looks = new Map();
	const look = (name) => {
		if (!looks.has(name)) {
			const [color, roughness, metalness, opacity = 1] = materials[name];
			const linear = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
			const material = document.createMaterial(name).setBaseColorFactor([...linear, opacity]).setRoughnessFactor(roughness).setMetallicFactor(metalness);
			if (opacity < 1) material.setAlphaMode('BLEND');
			looks.set(name, material);
		}
		return looks.get(name);
	};
	const made = new Map();
	const meshOf = ({ name, key = name, looks: list }) => {
		if (made.has(key)) return made.get(key);
		const mesh = document.createMesh(name);
		for (const [material, shape] of list) {
			const { positions, normals, indices } = simplify(weld(shape), 0.12);
			const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
			mesh.addPrimitive(document.createPrimitive().setAttribute('POSITION', accessor('VEC3', positions)).setAttribute('NORMAL', accessor('VEC3', normals)).setIndices(accessor('SCALAR', indices)).setMaterial(look(material)));
		}
		made.set(key, mesh);
		return mesh;
	};
	const node = (part) => {
		const { name, at, mirror, parts = [] } = part;
		const extras = Object.fromEntries(['out', 'hinge', 'openAngle', 'approximate', 'tells', 'marks', 'raised', 'notForLifting'].filter((key) => part[key] !== undefined).map((key) => [key, part[key]]));
		const own = document.createNode(name).setTranslation(at).setExtras(extras);
		// Its own node, since packing the file moves and scales whatever holds a mesh.
		const shape = document.createNode(`look-${name}`).setMesh(meshOf(part));
		if (mirror) shape.setScale([-1, 1, 1]);
		own.addChild(shape);
		for (const smaller of parts) own.addChild(node(smaller));
		return own;
	};
	for (const { name, replaces, parts } of workshop()) {
		const group = document.createNode(name).setExtras({ workshop: true, ...(replaces && { replaces }) });
		for (const part of parts) group.addChild(node(part));
		scene.addChild(group);
	}
	for (const [parent, part, origin] of always) parent.addChild(node({ ...part, at: part.at.map((value, k) => value - origin[k]) }));
	const faces = [...made.values()].reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((all, one) => all + one.getIndices().getCount() / 3, 0), 0);
	console.log(`workshop               ${faces.toLocaleString('en').padStart(9)} faces`);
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
