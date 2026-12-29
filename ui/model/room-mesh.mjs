/** Meshes for `fits.mjs`: the empty room as a closed one, things from files, and the picture of the cargo in the car. */
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { nets } from './nets.mjs';
import { flat } from './solid.mjs';
import { matrix } from './packing.mjs';
import { measures } from './measures.mjs';
import { seatNames, sillZ, spaceFor } from './space.mjs';

/** The room up to the front seats' backs, or the windscreen over a reclined one, as one closed mesh that faces outward. */
export function roomMesh(seats, cell = 0.02) {
	const { nominal, from, size } = spaceFor({ ...seats, tailgate: 'closed' }, measures, cell);
	const at = (i, j, k) => i + size[0] * (j + size[1] * k);
	const place = (i, j, k) => [from[0] + i * cell, from[1] + j * cell, from[2] + k * cell];
	const front = seats.passenger === 'reclined' ? 9 : sillZ + measures.lengthTwo.value + (seats.front ?? 0);
	const free = (p) => Math.min(nominal(...p), front - p[2]);
	// Only what hangs together with the boot: slivers under a seat are no room.
	const inside = new Uint8Array(size[0] * size[1] * size[2]);
	const start = [0, measures.floorHeight.value + 0.2, sillZ + 0.2].map((v, k) => Math.round((v - from[k]) / cell));
	const queue = [start];
	inside[at(...start)] = 1;
	while (queue.length) {
		const [i, j, k] = queue.pop();
		for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
			const n = [i + a, j + b, k + c];
			if (n.some((v, axis) => v < 1 || v > size[axis] - 2) || inside[at(...n)] || free(place(...n)) <= 0) continue;
			inside[at(...n)] = 1;
			queue.push(n);
		}
	}
	const f = (p) => {
		const n = p.map((v, k) => Math.round((v - from[k]) / cell));
		return n.every((v, k) => v >= 0 && v < size[k]) && inside[at(...n)] ? -Math.max(free(p), 1e-4) : Math.max(1e-4, -free(p));
	};
	return nets(f, { from, size, cell });
}

export function volumeOf({ positions: p, indices }) {
	let sum = 0;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => p.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3));
		sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
	}
	return sum;
}

export async function writeRoom(file, seats) {
	const full = roomMesh(seats);
	await MeshoptSimplifier.ready;
	// Flat walls need no thousands of triangles. Four millimeters is less than anything here is known to.
	const [indices] = MeshoptSimplifier.simplify(full.indices, full.positions, 3, 0, 0.004, ['ErrorAbsolute']);
	const mesh = { ...full, indices };
	if (extname(file).toLowerCase() === '.glb') await writeGlb(file, [['load-space', mesh]]);
	else writeFileSync(file, stl(mesh));
	return { liters: volumeOf(mesh) * 1000 };
}

/** Binary STL: 80 bytes of title, then normal and corners per triangle. */
export function stl({ positions, indices }) {
	const out = Buffer.alloc(84 + (indices.length / 3) * 50);
	out.write('Load space in meters, y up, z forward');
	out.writeUInt32LE(indices.length / 3, 80);
	for (let t = 0, at = 84; t < indices.length; t += 3, at += 50) {
		const corners = [0, 1, 2].map((k) => positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3));
		const [u, v] = [1, 2].map((k) => [0, 1, 2].map((n) => corners[k][n] - corners[0][n]));
		const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const length = Math.hypot(...n) || 1;
		[...n.map((one) => one / length), ...corners.flatMap((corner) => [...corner])].forEach((value, k) => out.writeFloatLE(value, at + k * 4));
	}
	return out;
}

function readStl(bytes) {
	const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1;
	const positions = [];
	if (bytes.length === 84 + count * 50) for (let t = 0; t < count; t++) for (let k = 0; k < 9; k++) positions.push(bytes.readFloatLE(84 + t * 50 + 12 + k * 4));
	else for (const [, x, y, z] of bytes.toString('latin1').matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) positions.push(Number(x), Number(y), Number(z));
	return positions;
}

async function readGlb(file) {
	await MeshoptDecoder.ready;
	const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file);
	const positions = [];
	for (const node of document.getRoot().listNodes()) {
		const m = node.getWorldMatrix();
		for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
			const at = primitive.getAttribute('POSITION');
			const order = primitive.getIndices()?.getArray() ?? Array.from({ length: at.getCount() }, (_, k) => k);
			for (const index of order) {
				const [x, y, z] = at.getElement(index, []);
				positions.push(...[0, 1, 2].map((k) => m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]));
			}
		}
	}
	return positions;
}

/** A thing from a file, as `boxThing` in `fits.mjs` makes them: its surface as points around the middle of its box. */
export async function readThing(file, unit) {
	const glb = extname(file).toLowerCase() === '.glb';
	const scale = { m: 1, cm: 0.01, mm: 0.001 }[unit ?? (glb ? 'm' : 'mm')];
	if (!scale) throw new Error('--unit is m, cm, or mm');
	const positions = (glb ? await readGlb(file) : readStl(readFileSync(file))).map((v) => v * scale);
	if (!positions.length || positions.length % 9 || !positions.every(Number.isFinite)) throw new Error('no triangles found in it');
	const min = [0, 1, 2].map((k) => positions.reduce((low, v, n) => (n % 3 === k && v < low ? v : low), Infinity));
	const max = [0, 1, 2].map((k) => positions.reduce((high, v, n) => (n % 3 === k && v > high ? v : high), -Infinity));
	const size = max.map((v, k) => v - min[k]);
	if (Math.max(...size) > 6 || Math.max(...size) < 0.03) throw new Error(`it's ${size.map((v) => v.toPrecision(3)).join(' × ')} m, which looks like the wrong --unit`);
	const middle = min.map((v, k) => (v + max[k]) / 2);
	for (let n = 0; n < positions.length; n++) positions[n] -= middle[n % 3];
	const half = size.map((v) => v / 2);
	// What sticks out hits first, so it's asked first.
	const spread = (step) => {
		const seen = new Map();
		const add = (p) => {
			const key = p.map((v) => Math.round(v / step)).join();
			const far = Math.max(...p.map((v, k) => Math.abs(v) / (half[k] || 1)));
			if (!(seen.get(key)?.far >= far)) seen.set(key, { far, p });
		};
		for (let t = 0; t < positions.length; t += 9) {
			const [a, b, c] = [0, 3, 6].map((k) => positions.slice(t + k, t + k + 3));
			const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...p.map((v, k) => v - q[k]))));
			const n = Math.max(1, Math.ceil(long / step));
			for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) add(a.map((v, k) => v + ((b[k] - v) * i + (c[k] - v) * j) / n));
		}
		return Float64Array.from([...seen.values()].sort((a, b) => b.far - a.far).flatMap(({ p }) => p));
	};
	const long = Math.max(...size);
	return { name: basename(file), size, half, corners: spread(long / 3), coarse: spread(Math.max(0.04, long / 24)), fine: spread(0.025), triangles: Float32Array.from(positions) };
}

async function writeGlb(file, meshes) {
	const document = new Document();
	const buffer = document.createBuffer();
	const scene = document.createScene('fits');
	for (const [name, { positions, normals, indices }] of meshes) {
		const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
		const primitive = document.createPrimitive().setAttribute('POSITION', accessor('VEC3', positions)).setAttribute('NORMAL', accessor('VEC3', normals)).setIndices(accessor('SCALAR', indices));
		scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
	}
	await new NodeIO().write(file, document);
}

function boxTriangles([x, y, z]) {
	const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d];
	const p = (i, j, k) => [i * x, j * y, k * z];
	return Float32Array.from([
		...quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)), ...quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1)),
		...quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1)), ...quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)),
		...quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)), ...quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1))
	]);
}

/** The seats' places for `stills`: how far each is folded and slid. */
export const seatPose = ({ folded = [], slide = 0 }) => Object.fromEntries(seatNames.map((name) => [name, { fold: folded.includes(name) ? 1 : 0, slide }]));

/** Two views next to each other: from above without the roof, and from behind with the tailgate open. */
export async function drawCargo(file, seats, items) {
	const { stills } = await import('./stills.mjs');
	const folder = mkdtempSync(join(tmpdir(), 'fits-'));
	try {
		const cargo = join(folder, 'cargo.glb');
		await writeGlb(cargo, items.map(({ thing, pose }, n) => {
			const m = matrix(pose.q);
			const from = thing.triangles ?? boxTriangles(thing.half);
			const positions = new Float32Array(from.length);
			for (let v = 0; v < from.length; v += 3) for (let k = 0; k < 3; k++) positions[v + k] = m[k * 3] * from[v] + m[k * 3 + 1] * from[v + 1] + m[k * 3 + 2] * from[v + 2] + pose.t[k];
			return [`cargo-${n}`, flat({ positions, indices: Uint32Array.from({ length: positions.length / 3 }, (_, k) => k) })];
		}));
		const shared = { file: join(import.meta.dirname, 'prius-plus.glb'), extra: cargo, seats: seatPose(seats) };
		await stills([{ name: 'fits', ...shared, sheet: [
			{ from: [3.1, 3.4, -3.4], at: [0, 0.8, -0.8], fov: 30, cut: 1.05, only: '^(interior|lining|tire|rim-summer|body|cargo)', width: 1000, height: 800 },
			{ from: [0.9, 1.75, -5.2], at: [0, 1, -1], fov: 26, open: { tailgate: 1 }, width: 1000, height: 800 }
		] }], folder);
		renameSync(join(folder, 'fits.webp'), file);
	} catch (error) {
		if (error.code !== 'EXDEV') throw error;
		writeFileSync(file, readFileSync(join(folder, 'fits.webp')));
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
