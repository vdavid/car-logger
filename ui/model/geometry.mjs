/** Triangle-soup helpers. A mesh is `{ positions: Float32Array, normals: Float32Array, indices: Uint32Array }`. */

/** Column-major 4x4 (glTF) applied to a mesh; normals go through the rotation and scale's inverse transpose. */
export function transform(mesh, m) {
	const { positions, normals } = mesh;
	const p = new Float32Array(positions.length);
	const n = new Float32Array(normals.length);
	const [a, b, c, , d, e, f, , g, h, i] = m;
	// The cofactor matrix is the inverse transpose times the determinant; normalizing drops the scale.
	const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
	const s = Math.sign(det) || 1;
	const co = [
		[e * i - f * h, f * g - d * i, d * h - e * g],
		[c * h - b * i, a * i - c * g, b * g - a * h],
		[b * f - c * e, c * d - a * f, a * e - b * d]
	];
	for (let v = 0; v < positions.length; v += 3) {
		const [x, y, z] = [positions[v], positions[v + 1], positions[v + 2]];
		p[v] = a * x + d * y + g * z + m[12];
		p[v + 1] = b * x + e * y + h * z + m[13];
		p[v + 2] = c * x + f * y + i * z + m[14];
		const out = [0, 1, 2].map(
			(k) => s * (co[0][k] * normals[v] + co[1][k] * normals[v + 1] + co[2][k] * normals[v + 2])
		);
		const len = Math.hypot(...out) || 1;
		for (let k = 0; k < 3; k++) n[v + k] = out[k] / len;
	}
	const indices = Uint32Array.from(mesh.indices);
	// A mirrored node turns its triangles inside out.
	if (s < 0)
		for (let t = 0; t < indices.length; t += 3)
			[indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
	return { positions: p, normals: n, indices };
}

export function bounds(meshes) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const { positions } of meshes)
		for (let v = 0; v < positions.length; v++) {
			const k = v % 3;
			if (positions[v] < min[k]) min[k] = positions[v];
			if (positions[v] > max[k]) max[k] = positions[v];
		}
	return { min, max };
}

export function concat(meshes) {
	const count = (key) => meshes.reduce((sum, m) => sum + m[key].length, 0);
	const out = {
		positions: new Float32Array(count('positions')),
		normals: new Float32Array(count('normals')),
		indices: new Uint32Array(count('indices'))
	};
	let v = 0;
	let i = 0;
	for (const m of meshes) {
		out.positions.set(m.positions, v);
		out.normals.set(m.normals, v);
		for (let k = 0; k < m.indices.length; k++) out.indices[i + k] = m.indices[k] + v / 3;
		v += m.positions.length;
		i += m.indices.length;
	}
	return out;
}

/** One entry per triangle: the id of the connected piece (by position, so normal seams don't cut) it belongs to. */
export function pieces(mesh) {
	const { positions, indices } = mesh;
	const count = positions.length / 3;
	const parent = Uint32Array.from({ length: count }, (_, k) => k);
	const find = (k) => {
		while (parent[k] !== k) k = parent[k] = parent[parent[k]];
		return k;
	};
	const seen = new Map();
	for (let v = 0; v < count; v++) {
		const key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`;
		const first = seen.get(key);
		if (first === undefined) seen.set(key, v);
		else parent[find(v)] = find(first);
	}
	for (let t = 0; t < indices.length; t += 3) {
		parent[find(indices[t])] = find(indices[t + 1]);
		parent[find(indices[t + 1])] = find(indices[t + 2]);
	}
	return Array.from({ length: indices.length / 3 }, (_, t) => find(indices[t * 3]));
}

/** Splits a mesh by `name(center, id)` of each connected piece, so a pane or a wheel never gets cut in two. */
export function splitByPiece(mesh, name) {
	const ids = pieces(mesh);
	const boxes = new Map();
	ids.forEach((id, t) => {
		const box = boxes.get(id) ?? { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
		boxes.set(id, box);
		for (let c = 0; c < 3; c++)
			for (let k = 0; k < 3; k++) {
				const value = mesh.positions[mesh.indices[t * 3 + c] * 3 + k];
				box.min[k] = Math.min(box.min[k], value);
				box.max[k] = Math.max(box.max[k], value);
			}
	});
	const names = new Map();
	for (const [id, { min, max }] of boxes) names.set(id, name(min.map((lo, k) => (lo + max[k]) / 2), id));
	const groups = new Map();
	ids.forEach((id, t) => {
		const key = names.get(id);
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(...mesh.indices.subarray(t * 3, t * 3 + 3));
	});
	return new Map(
		[...groups].map(([key, indices]) => [key, { ...mesh, indices: Uint32Array.from(indices) }])
	);
}

/** Merges vertices equal in position and (nearly) in normal, and drops unused ones and empty triangles. */
export function weld(mesh) {
	const seen = new Map();
	const positions = [];
	const normals = [];
	const indices = [];
	// A hundredth of a millimeter; about a degree.
	const keyOf = (v) => {
		const p = mesh.positions.subarray(v * 3, v * 3 + 3);
		const n = mesh.normals.subarray(v * 3, v * 3 + 3);
		return `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)},${Math.round(n[0] * 60)},${Math.round(n[1] * 60)},${Math.round(n[2] * 60)}`;
	};
	const idOf = (key, v) => {
		let id = seen.get(key);
		if (id === undefined) {
			id = positions.length / 3;
			seen.set(key, id);
			for (let k = 0; k < 3; k++) {
				positions.push(mesh.positions[v * 3 + k]);
				normals.push(mesh.normals[v * 3 + k]);
			}
		}
		return id;
	};
	for (let t = 0; t < mesh.indices.length; t += 3) {
		const corners = mesh.indices.subarray(t, t + 3);
		const [a, b, c] = Array.from(corners, keyOf);
		if (a === b || b === c || c === a) continue;
		indices.push(idOf(a, corners[0]), idOf(b, corners[1]), idOf(c, corners[2]));
	}
	return {
		positions: Float32Array.from(positions),
		normals: Float32Array.from(normals),
		indices: Uint32Array.from(indices)
	};
}

/** Area-weighted smooth normals, for a source without them. */
export function smoothNormals(positions, indices) {
	const normals = new Float32Array(positions.length);
	const at = (v, k) => positions[v * 3 + k];
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
		const u = [0, 1, 2].map((k) => at(b, k) - at(a, k));
		const w = [0, 1, 2].map((k) => at(c, k) - at(a, k));
		const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
		for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v * 3 + k] += n[k];
	}
	for (let v = 0; v < normals.length; v += 3) {
		const len = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
		for (let k = 0; k < 3; k++) normals[v + k] /= len;
	}
	return normals;
}

/** Moves every vertex through `f([x, y, z])`, a smooth map that never folds; normals follow its local slope. */
export function warp(mesh, f) {
	const positions = new Float32Array(mesh.positions.length);
	const normals = new Float32Array(mesh.normals);
	const h = 1e-4;
	for (let v = 0; v < positions.length; v += 3) {
		const p = [mesh.positions[v], mesh.positions[v + 1], mesh.positions[v + 2]];
		const q = f(p);
		positions.set(q, v);
		if (q[0] === p[0] && q[1] === p[1] && q[2] === p[2]) continue;
		// Columns of the Jacobian; their cross products make its inverse transpose, up to scale.
		const [a, b, c] = [0, 1, 2].map((k) => {
			const moved = f(p.map((value, i) => (i === k ? value + h : value)));
			return moved.map((value, i) => (value - q[i]) / h);
		});
		const cross = (m, n) => [m[1] * n[2] - m[2] * n[1], m[2] * n[0] - m[0] * n[2], m[0] * n[1] - m[1] * n[0]];
		const columns = [cross(b, c), cross(c, a), cross(a, b)];
		const n = [0, 1, 2].map(
			(i) =>
				columns[0][i] * mesh.normals[v] + columns[1][i] * mesh.normals[v + 1] + columns[2][i] * mesh.normals[v + 2]
		);
		const length = Math.hypot(...n) || 1;
		for (let k = 0; k < 3; k++) normals[v + k] = n[k] / length;
	}
	return { positions, normals, indices: mesh.indices };
}

/**
 * Cuts a mesh along planes `[nx, ny, nz, d]`: `inside` is where `n · p <= d` for all of them, `outside` the rest.
 * Triangles on a plane are split, so the edge is clean whatever the mesh's density.
 */
export function clip(mesh, planes) {
	const positions = Array.from(mesh.positions);
	const normals = Array.from(mesh.normals);
	const outside = [];
	let inside = Array.from(mesh.indices);
	for (const [nx, ny, nz, d] of planes) {
		const next = [];
		const edges = new Map();
		const far = (v) => nx * positions[v * 3] + ny * positions[v * 3 + 1] + nz * positions[v * 3 + 2] - d;
		const between = (a, b) => {
			// Both triangles on an edge must get the same new vertex.
			const [lo, hi] = a < b ? [a, b] : [b, a];
			const key = `${lo}/${hi}`;
			if (!edges.has(key)) {
				const t = far(lo) / (far(lo) - far(hi));
				edges.set(key, positions.length / 3);
				const mix = (from) => [0, 1, 2].map((k) => from[lo * 3 + k] * (1 - t) + from[hi * 3 + k] * t);
				const n = mix(normals);
				const length = Math.hypot(...n) || 1;
				positions.push(...mix(positions));
				normals.push(...n.map((value) => value / length));
			}
			return edges.get(key);
		};
		for (let t = 0; t < inside.length; t += 3) {
			const corners = [inside[t], inside[t + 1], inside[t + 2]];
			const kept = [];
			const cut = [];
			for (let k = 0; k < 3; k++) {
				const [v, after] = [corners[k], corners[(k + 1) % 3]];
				const [here, there] = [far(v) <= 0, far(after) <= 0];
				(here ? kept : cut).push(v);
				if (here !== there) {
					const middle = between(v, after);
					kept.push(middle);
					cut.push(middle);
				}
			}
			for (const [polygon, into] of [[kept, next], [cut, outside]])
				for (let k = 2; k < polygon.length; k++) into.push(polygon[0], polygon[k - 1], polygon[k]);
		}
		inside = next;
	}
	const shared = { positions: Float32Array.from(positions), normals: Float32Array.from(normals) };
	return {
		inside: { ...shared, indices: Uint32Array.from(inside) },
		outside: { ...shared, indices: Uint32Array.from(outside) }
	};
}
