/** Reads a Wavefront OBJ into pieces, one per group and material: `{ material, node, mesh }`, polygons as fans. */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export async function readObj(path) {
	const v = [];
	const vn = [];
	const open = new Map();
	let node = '(unnamed)';
	let material = '(none)';
	let piece;
	const current = () => {
		const key = `${material}\0${node}`;
		if (!open.has(key)) open.set(key, { material, node, positions: [], normals: [], indices: [], seen: new Map() });
		return open.get(key);
	};
	for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
		const [kind, ...rest] = line.trim().split(/\s+/);
		if (kind === 'v') v.push(+rest[0], +rest[1], +rest[2]);
		else if (kind === 'vn') vn.push(+rest[0], +rest[1], +rest[2]);
		else if (kind === 'g' || kind === 'o') [node, piece] = [rest.join(' '), null];
		else if (kind === 'usemtl') [material, piece] = [rest.join(' '), null];
		else if (kind === 'f') {
			piece ??= current();
			const corners = rest.map((corner) => cornerIndex(piece, corner));
			for (let k = 2; k < corners.length; k++) piece.indices.push(corners[0], corners[k - 1], corners[k]);
		}
	}
	return [...open.values()].map((p) => ({
		material: p.material,
		node: p.node,
		mesh: {
			positions: Float32Array.from(p.positions),
			normals: Float32Array.from(p.normals),
			indices: Uint32Array.from(p.indices)
		}
	}));

	function cornerIndex(into, corner) {
		const [position, , normal] = corner.split('/').map(Number);
		if (!normal) throw new Error(`This OBJ has a corner without a normal: ${corner}`);
		// A negative index counts back from the latest one.
		const p = position < 0 ? v.length / 3 + position : position - 1;
		const n = normal < 0 ? vn.length / 3 + normal : normal - 1;
		const key = `${p}/${n}`;
		let id = into.seen.get(key);
		if (id === undefined) {
			id = into.positions.length / 3;
			into.seen.set(key, id);
			into.positions.push(v[p * 3], v[p * 3 + 1], v[p * 3 + 2]);
			into.normals.push(vn[n * 3], vn[n * 3 + 1], vn[n * 3 + 2]);
		}
		return id;
	}
}
