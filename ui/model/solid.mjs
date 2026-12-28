/**
 * Pure geometry for parts that open: seeing a part's outline from one side, cutting along it, and giving sheets a
 * thickness. A `view` looks along one axis: `{ u, v, depth, sign }`, axis numbers, where `sign` points at the viewer.
 */
import earcut from 'earcut';
import { clip, concat, weld } from './geometry.mjs';

export function triangles(positions, indices) {
	const normals = new Float32Array(positions.length);
	const mesh = { positions: Float32Array.from(positions), normals, indices: Uint32Array.from(indices) };
	return flat(mesh);
}

/** Own vertices for each triangle, with its true normal: for plain inner parts. */
export function flat({ positions, indices }) {
	const out = { positions: [], normals: [], indices: [] };
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => [...positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3)]);
		const n = cross(minus(b, a), minus(c, a));
		const length = Math.hypot(...n);
		if (length < 1e-10) continue;
		for (const p of [a, b, c]) {
			out.indices.push(out.positions.length / 3);
			out.positions.push(...p);
			out.normals.push(...n.map((value) => value / length));
		}
	}
	return { positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), indices: Uint32Array.from(out.indices) };
}

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Moves every vertex through `f`, normals untouched. */
export function moved(mesh, f) {
	const positions = new Float32Array(mesh.positions.length);
	for (let v = 0; v < positions.length; v += 3) positions.set(f([...mesh.positions.subarray(v, v + 3)]), v);
	return { ...mesh, positions };
}

/** The same sheet, seen from behind. */
export function flipped(mesh) {
	const indices = Uint32Array.from(mesh.indices);
	for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
	return { positions: mesh.positions, normals: mesh.normals.map((n) => -n), indices };
}

/** The sheet's open edges as `[from, to]` points, in the order its triangles run. */
export function openEdges(mesh) {
	const key = (v) => [0, 1, 2].map((k) => Math.round(mesh.positions[v * 3 + k] * 1e5)).join();
	const edges = new Map();
	for (let t = 0; t < mesh.indices.length; t += 3)
		for (let c = 0; c < 3; c++) {
			const [a, b] = [mesh.indices[t + c], mesh.indices[t + ((c + 1) % 3)]];
			edges.set(`${key(a)}|${key(b)}`, [a, b]);
		}
	const at = (v) => [...mesh.positions.subarray(v * 3, v * 3 + 3)];
	return [...edges].filter(([k]) => !edges.has(k.split('|').reverse().join('|'))).map(([, [a, b]]) => [at(a), at(b)]);
}

/** Walls from a sheet's edges to where `to` puts them, behind the sheet; they face away from it. */
export function walls(edges, to) {
	const positions = [];
	const indices = [];
	for (const [a, b] of edges) {
		const at = positions.length / 3;
		positions.push(...a, ...to(a), ...to(b), ...b);
		indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
	}
	return triangles(positions, indices);
}

/** An outline's edges, running so that `walls` along them face into the outline. */
export function ring(points, view, at) {
	const counterclockwiseTo = (view.v - view.u + 3) % 3 === 1 ? 1 : -1;
	const seen = points.map(at);
	return seen.map((p, k) => {
		const q = seen[(k + 1) % seen.length];
		return counterclockwiseTo === view.sign ? [q, p] : [p, q];
	});
}

/** What a mesh covers in a view, on a grid, with how near its nearest surface is (`depth * sign`). */
export function silhouette(meshes, view, cell = 0.002, margin = 0.03) {
	let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
	const corners = [];
	for (const { positions, indices } of meshes)
		for (const i of indices) {
			const [u, v, d] = [positions[i * 3 + view.u], positions[i * 3 + view.v], positions[i * 3 + view.depth] * view.sign];
			corners.push(u, v, d);
			[u0, v0, u1, v1] = [Math.min(u0, u), Math.min(v0, v), Math.max(u1, u), Math.max(v1, v)];
		}
	[u0, v0] = [u0 - margin, v0 - margin];
	const [w, h] = [Math.ceil((u1 + margin - u0) / cell), Math.ceil((v1 + margin - v0) / cell)];
	const near = new Float32Array(w * h).fill(-Infinity);
	for (let t = 0; t < corners.length; t += 9) {
		const [au, av, ad, bu, bv, bd, cu, cv, cd] = corners.slice(t, t + 9);
		const area = (bu - au) * (cv - av) - (cu - au) * (bv - av);
		const span = (lo, a, b, c, most) => [
			Math.max(0, Math.floor((Math.min(a, b, c) - lo) / cell - 0.5)),
			Math.min(most - 1, Math.ceil((Math.max(a, b, c) - lo) / cell - 0.5))
		];
		const [i0, i1] = span(u0, au, bu, cu, w);
		const [j0, j1] = span(v0, av, bv, cv, h);
		if (Math.abs(area) < 1e-12) continue;
		for (let j = j0; j <= j1; j++)
			for (let i = i0; i <= i1; i++) {
				const [u, v] = [u0 + (i + 0.5) * cell, v0 + (j + 0.5) * cell];
				const b = ((u - au) * (cv - av) - (cu - au) * (v - av)) / area;
				const c = ((bu - au) * (v - av) - (u - au) * (bv - av)) / area;
				if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
				near[j * w + i] = Math.max(near[j * w + i], ad + b * (bd - ad) + c * (cd - ad));
			}
	}
	return { u0, v0, w, h, cell, near, view };
}

/** Reads a silhouette's depth at a point; next to the shape, the nearest covered place counts. */
export function nearestDepth({ u0, v0, w, h, cell, near }, u, v, reach = 0.2) {
	const [i, j] = [Math.floor((u - u0) / cell), Math.floor((v - v0) / cell)];
	for (let r = 0; r <= reach / cell; r++) {
		let best = -Infinity;
		for (let dj = -r; dj <= r; dj++)
			for (let di = -r; di <= r; di += Math.abs(dj) === r ? 1 : 2 * r || 1) {
				const [x, y] = [i + di, j + dj];
				if (x >= 0 && y >= 0 && x < w && y < h) best = Math.max(best, near[y * w + x]);
			}
		if (best > -Infinity) return best;
	}
	return undefined;
}

/** For each cell, the distance (in cells) to the nearest `true` one; exact, one axis at a time. */
function distances(filled, w, h) {
	const far = 1e9;
	const line = (f, n) => {
		const out = new Float64Array(n);
		const at = new Int32Array(n);
		const from = new Float64Array(n + 1);
		let k = 0;
		from[0] = -Infinity;
		from[1] = Infinity;
		for (let q = 1; q < n; q++) {
			const meet = () => (f[q] + q * q - (f[at[k]] + at[k] * at[k])) / (2 * q - 2 * at[k]);
			while (meet() <= from[k]) k--;
			from[k + 1] = meet();
			at[++k] = q;
			from[k + 1] = Infinity;
		}
		for (let q = 0, j = 0; q < n; q++) {
			while (from[j + 1] < q) j++;
			out[q] = (q - at[j]) ** 2 + f[at[j]];
		}
		return out;
	};
	const d = Float64Array.from(filled, (f) => (f ? 0 : far));
	for (let i = 0; i < w; i++) line(Float64Array.from({ length: h }, (_, j) => d[j * w + i]), h).forEach((value, j) => (d[j * w + i] = value));
	for (let j = 0; j < h; j++) d.set(line(d.slice(j * w, j * w + w), w), j * w);
	return d.map(Math.sqrt);
}

/**
 * The outer outline of a silhouette, `[u, v]` counterclockwise. Seams up to `close` wide are bridged first; then it's
 * drawn in by `inset`; corners closer to a straight line than `tolerance` are dropped.
 */
export function outline({ u0, v0, w, h, cell, near }, { close = 0.012, inset = 0, tolerance = 0.003 } = {}) {
	const filled = Array.from(near, (d) => d > -Infinity);
	const grown = distances(filled, w, h).map((d) => d <= close / 2 / cell);
	const outside = distances(Array.from(grown, (g) => !g), w, h);
	const inside = (i, j) => i >= 0 && j >= 0 && i < w && j < h && outside[j * w + i] > (close / 2 + inset) / cell;
	const next = new Map();
	const add = (a, b) => next.set(a.join(), [...(next.get(a.join()) ?? []), b]);
	for (let j = 0; j < h; j++)
		for (let i = 0; i < w; i++) {
			if (!inside(i, j)) continue;
			if (!inside(i, j - 1)) add([i, j], [i + 1, j]);
			if (!inside(i + 1, j)) add([i + 1, j], [i + 1, j + 1]);
			if (!inside(i, j + 1)) add([i + 1, j + 1], [i, j + 1]);
			if (!inside(i - 1, j)) add([i, j + 1], [i, j]);
		}
	let best = [];
	let bestArea = 0;
	while (next.size) {
		const loop = [];
		let at = next.keys().next().value;
		while (next.has(at)) {
			const list = next.get(at);
			const to = list.pop();
			if (!list.length) next.delete(at);
			loop.push(to);
			at = to.join();
		}
		const area = areaOf(loop);
		if (area > bestArea) [best, bestArea] = [loop, area];
	}
	const points = best.map(([i, j]) => [u0 + i * cell, v0 + j * cell]);
	const opposite = points.reduce((far, p, k) => (Math.hypot(p[0] - points[0][0], p[1] - points[0][1]) > Math.hypot(points[far][0] - points[0][0], points[far][1] - points[0][1]) ? k : far), 0);
	return [...thinned(points.slice(0, opposite + 1), tolerance).slice(0, -1), ...thinned([...points.slice(opposite), points[0]], tolerance).slice(0, -1)];
}

export const areaOf = (loop) => loop.reduce((sum, [x, y], k) => sum + (x * loop[(k + 1) % loop.length][1] - loop[(k + 1) % loop.length][0] * y) / 2, 0);

function thinned(points, tolerance) {
	const [a, b] = [points[0], points.at(-1)];
	let worst = 0;
	let where = 0;
	for (let k = 1; k < points.length - 1; k++) {
		const d = toSegment(points[k], a, b);
		if (d > worst) [worst, where] = [d, k];
	}
	if (worst <= tolerance) return [a, b];
	return [...thinned(points.slice(0, where + 1), tolerance).slice(0, -1), ...thinned(points.slice(where), tolerance)];
}

export function toSegment([x, y], [ax, ay], [bx, by]) {
	const [dx, dy] = [bx - ax, by - ay];
	const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
	return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Cuts a mesh along an outline in a view: `inside`, `outside`, and in `seams` the lines it was cut along within the outline. */
export function cutAlong(mesh, points, view) {
	const ids = earcut(points.flat());
	const seams = [];
	const pieces = [];
	for (let t = 0; t < ids.length; t += 3) {
		let corners = [ids[t], ids[t + 1], ids[t + 2]];
		if (areaOf(corners.map((i) => points[i])) < 0) corners = corners.reverse();
		pieces.push(
			corners.map((i, k) => {
				const j = corners[(k + 1) % 3];
				const [[x0, y0], [x1, y1]] = [points[i], points[j]];
				if (Math.abs(i - j) !== 1 && Math.abs(i - j) !== points.length - 1) seams.push([points[i], points[j]]);
				const length = Math.hypot(x1 - x0, y1 - y0);
				const plane = [0, 0, 0, 0];
				plane[view.u] = (y1 - y0) / length;
				plane[view.v] = (x0 - x1) / length;
				plane[3] = plane[view.u] * x0 + plane[view.v] * y0;
				return plane;
			})
		);
	}
	const whole = { inside: [], outside: [] };
	const parts = { inside: [], outside: [] };
	const at = (v) => [mesh.positions[v * 3 + view.u], mesh.positions[v * 3 + view.v]];
	for (let t = 0; t < mesh.indices.length; t += 3) {
		const triangle = mesh.indices.subarray(t, t + 3);
		const flat = Array.from(triangle, at);
		if (!points.some((p, k) => touches(flat, p, points[(k + 1) % points.length]))) {
			whole[contains(points, flat[0]) ? 'inside' : 'outside'].push(...triangle);
			continue;
		}
		// One triangle at a time, and only those a piece reaches, or each cut would shatter all that's left.
		let left = [weld({ ...mesh, indices: triangle })];
		for (const planes of pieces)
			left = left.flatMap((one) => {
				const cut = clip(one, planes);
				const inside = weld(cut.inside);
				if (!inside.indices.length) return [one];
				parts.inside.push(inside);
				return singles(weld(cut.outside));
			});
		parts.outside.push(...left.filter((one) => one.indices.length));
	}
	const all = (side) => weld(concat([{ ...mesh, indices: Uint32Array.from(whole[side]) }, ...parts[side]]));
	return { inside: all('inside'), outside: all('outside'), seams };
}

const singles = (mesh) =>
	Array.from({ length: mesh.indices.length / 3 }, (_, t) => weld({ ...mesh, indices: mesh.indices.slice(t * 3, t * 3 + 3) }));

export function contains(points, [x, y]) {
	let odd = false;
	points.forEach(([x0, y0], k) => {
		const [x1, y1] = points[(k + 1) % points.length];
		if (y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0)) odd = !odd;
	});
	return odd;
}

/** Whether a segment runs through a triangle: it's trimmed by each side in turn, and something has to be left. */
function touches(triangle, a, b) {
	const turn = Math.sign(areaOf(triangle)) || 1;
	let [from, to] = [0, 1];
	for (let k = 0; k < 3; k++) {
		const [p, q] = [triangle[k], triangle[(k + 1) % 3]];
		const side = ([x, y]) => turn * ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]));
		const [here, there] = [side(a), side(b)];
		if (here < 0 && there < 0) return false;
		if (here < 0) from = Math.max(from, here / (here - there));
		if (there < 0) to = Math.min(to, here / (here - there));
	}
	return from < to;
}

/** A flat face over an outline, seen from the view's side, at the depth `at` gives for each point. */
export function face(points, view, at) {
	const positions = points.flatMap(([u, v]) => {
		const p = [0, 0, 0];
		[p[view.u], p[view.v], p[view.depth]] = [u, v, at([u, v])];
		return p;
	});
	const mesh = triangles(positions, earcut(points.flat()));
	const wrong = mesh.normals.length && mesh.normals[view.depth] * view.sign < 0;
	return wrong ? flipped(mesh) : mesh;
}

/** Rodrigues: a point turned by `angle` around a unit axis through `origin`. */
export function turned(point, origin, axis, angle) {
	const p = minus(point, origin);
	const [c, s] = [Math.cos(angle), Math.sin(angle)];
	const x = cross(axis, p);
	const along = axis[0] * p[0] + axis[1] * p[1] + axis[2] * p[2];
	return p.map((value, k) => origin[k] + value * c + x[k] * s + axis[k] * along * (1 - c));
}
