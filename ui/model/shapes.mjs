/** Plain solids for the workshop parts: each a mesh around the origin, in meters, with creases where it has edges. */
import { concat } from './geometry.mjs';
import { flat } from './solid.mjs';

const mesh = (positions, normals, indices) => ({ positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) });

/** A box with rounded edges, `size` in all. */
export function box([w, h, d], round = 0.008) {
	const half = [w / 2, h / 2, d / 2];
	const r = Math.min(round, ...half.map((v) => v * 0.98));
	const [positions, normals, indices] = [[], [], []];
	for (let axis = 0; axis < 3; axis++)
		for (const side of [1, -1]) {
			const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
			const at = positions.length / 3;
			const lines = (k) => [-half[k], -half[k] + r, half[k] - r, half[k]];
			for (const b of lines(v))
				for (const a of lines(u)) {
					const p = [0, 0, 0];
					[p[axis], p[u], p[v]] = [side * half[axis], a, b];
					const core = p.map((value, k) => Math.max(-half[k] + r, Math.min(half[k] - r, value)));
					const n = p.map((value, k) => value - core[k]);
					const length = Math.hypot(...n) || 1;
					positions.push(...core.map((value, k) => value + (n[k] / length) * r));
					normals.push(...n.map((value) => value / length));
				}
			for (let j = 0; j < 3; j++)
				for (let i = 0; i < 3; i++) {
					const q = at + j * 4 + i;
					indices.push(...(side > 0 ? [q, q + 1, q + 5, q, q + 5, q + 4] : [q, q + 5, q + 1, q, q + 4, q + 5]));
				}
		}
	return mesh(positions, normals, indices);
}

/** Turned on a lathe around y: `profile` is `[radius, y]` from the bottom up, outside. `soft` rounds over its corners. */
export function lathe(profile, around = 20, soft = false) {
	const [positions, normals, indices] = [[], [], []];
	const slope = (k) => {
		const [[r0, y0], [r1, y1]] = [profile[k], profile[k + 1]];
		const length = Math.hypot(r1 - r0, y1 - y0) || 1;
		return [(y1 - y0) / length, -(r1 - r0) / length];
	};
	for (let k = 0; k < profile.length - 1; k++) {
		const at = positions.length / 3;
		for (const end of [0, 1]) {
			let [nr, ny] = slope(k);
			const next = soft && (end ? k + 1 < profile.length - 1 && slope(k + 1) : k > 0 && slope(k - 1));
			if (next) {
				const length = Math.hypot(nr + next[0], ny + next[1]) || 1;
				[nr, ny] = [(nr + next[0]) / length, (ny + next[1]) / length];
			}
			const [r, y] = profile[k + end];
			for (let i = 0; i <= around; i++) {
				const a = (2 * Math.PI * i) / around;
				positions.push(r * Math.cos(a), y, -r * Math.sin(a));
				normals.push(nr * Math.cos(a), ny, -nr * Math.sin(a));
			}
		}
		for (let i = 0; i < around; i++) {
			const [a, b] = [at + i, at + around + 1 + i];
			if (profile[k][0] > 1e-6) indices.push(a, a + 1, b + 1);
			if (profile[k + 1][0] > 1e-6) indices.push(a, b + 1, b);
		}
	}
	return mesh(positions, normals, indices);
}
/** An upright can. */
export const can = (radius, height, { around = 20, bevel = Math.min(0.003, radius / 4), top = radius } = {}) =>
	lathe([[0, -height / 2], [radius - bevel, -height / 2], [radius, -height / 2 + bevel], [top, height / 2 - bevel], [top - bevel, height / 2], [0, height / 2]], around);
/** An upright pipe, open at both ends, or a flat ring. */
export const pipe = (outer, inner, height, around = 20) => lathe([[inner, height / 2], [inner, -height / 2], [outer, -height / 2], [outer, height / 2], [inner, height / 2]], around);

/** An upright prism over an outline of `[x, z]` places, counterclockwise from above; convex, or a star around its middle. */
export function prism(points, height) {
	const positions = [];
	const middle = [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
	const [low, high] = [-height / 2, height / 2];
	let area = 0;
	points.forEach(([x, z], k) => (area += x * points[(k + 1) % points.length][1] - points[(k + 1) % points.length][0] * z));
	const list = area < 0 ? points : points.toReversed();
	list.forEach(([x0, z0], k) => {
		const [x1, z1] = list[(k + 1) % list.length];
		positions.push(x0, low, z0, x1, low, z1, x1, high, z1, x0, low, z0, x1, high, z1, x0, high, z0);
		positions.push(middle[0], high, middle[1], x0, high, z0, x1, high, z1, middle[0], low, middle[1], x1, low, z1, x0, low, z0);
	});
	return flat({ positions: Float32Array.from(positions), indices: Uint32Array.from({ length: positions.length / 3 }, (_, k) => k) });
}
/** A nut or a bolt's head, upright: `wide` across its flats. */
export const hex = (wide, height) => prism(Array.from({ length: 6 }, (_, k) => [0, 1].map((n) => (wide / Math.sqrt(3)) * (n ? Math.sin : Math.cos)((k * Math.PI) / 3))), height);

/** A round hose or bar along a smooth way through `points`. `radius` may change along it: `(t) => meters`. */
export function hose(points, radius, { around = 10, steps = 6, closed = false } = {}) {
	const at = (k) => points[closed ? (k + points.length) % points.length : Math.max(0, Math.min(points.length - 1, k))];
	const way = [];
	const spans = closed ? points.length : points.length - 1;
	for (let k = 0; k < spans; k++)
		for (let s = 0; s < steps; s++) {
			const t = s / steps;
			const [a, b, c, d] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
			way.push(b.map((_, i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t ** 3)));
		}
	way.push(closed ? way[0] : points.at(-1));
	const unit = (v) => v.map((value) => value / (Math.hypot(...v) || 1));
	const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
	const [positions, normals, indices] = [[], [], []];
	let side;
	way.forEach((p, n) => {
		const [before, after] = closed ? [way[(n - 1 + way.length - 1) % (way.length - 1)], way[(n + 1) % (way.length - 1)]] : [way[Math.max(0, n - 1)], way[Math.min(way.length - 1, n + 1)]];
		const along = unit(after.map((v, i) => v - before[i]));
		// Carried along, so the hose never twists.
		side = unit(cross(along, cross(side ?? (Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), along)));
		const up = cross(along, side);
		const r = typeof radius === 'function' ? radius(n / (way.length - 1)) : radius;
		for (let i = 0; i <= around; i++) {
			const a = (2 * Math.PI * i) / around;
			const out = side.map((v, k) => v * Math.cos(a) + up[k] * Math.sin(a));
			positions.push(...p.map((v, k) => v + out[k] * r));
			normals.push(...out);
		}
	});
	for (let n = 0; n < way.length - 1; n++)
		for (let i = 0; i < around; i++) {
			const [a, b] = [n * (around + 1) + i, (n + 1) * (around + 1) + i];
			indices.push(a, a + 1, b + 1, a, b + 1, b);
		}
	const tube = mesh(positions, normals, indices);
	if (closed) return tube;
	// Caps, as fans over both ends.
	const caps = [];
	for (const [n, turn] of [[0, 1], [way.length - 1, 0]])
		for (let i = 1; i < around - 1; i++) {
			const ring = (k) => positions.slice((n * (around + 1) + k) * 3, (n * (around + 1) + k) * 3 + 3);
			caps.push(...ring(0), ...ring(turn ? i + 1 : i), ...ring(turn ? i : i + 1));
		}
	return concat([tube, flat({ positions: Float32Array.from(caps), indices: Uint32Array.from({ length: caps.length / 3 }, (_, k) => k) })]);
}

/** Pleats side by side along x, `size` in all, folding up and down. */
export function pleats([w, h, d], count) {
	const positions = [];
	for (let k = 0; k < count * 2; k++) {
		const [x0, x1] = [k, k + 1].map((n) => -w / 2 + (w * n) / (count * 2));
		const [y0, y1] = k % 2 ? [h / 2, -h / 2] : [-h / 2, h / 2];
		const [a, b, c, e] = [[x0, y0, d / 2], [x1, y1, d / 2], [x1, y1, -d / 2], [x0, y0, -d / 2]];
		positions.push(...a, ...b, ...c, ...a, ...c, ...e, ...a, ...c, ...b, ...a, ...e, ...c);
	}
	return flat({ positions: Float32Array.from(positions), indices: Uint32Array.from({ length: positions.length / 3 }, (_, k) => k) });
}

/** Turned by `[x, y, z]` degrees, in that order, scaled, and moved. */
export function put(shape, at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1]) {
	const [a, b, c] = turn.map((v) => (v * Math.PI) / 180);
	const spin = ([x, y, z]) => {
		[y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
		[x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
		return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z];
	};
	const { positions, normals, indices } = shape;
	const out = { positions: new Float32Array(positions.length), normals: new Float32Array(normals.length), indices };
	for (let v = 0; v < positions.length; v += 3) {
		const p = spin([0, 1, 2].map((k) => positions[v + k] * scale[k]));
		const n = spin([0, 1, 2].map((k) => normals[v + k] / scale[k]));
		const length = Math.hypot(...n) || 1;
		for (let k = 0; k < 3; k++) {
			out.positions[v + k] = p[k] + at[k];
			out.normals[v + k] = n[k] / length;
		}
	}
	return out;
}
export const many = (count, make) => concat(Array.from({ length: count }, (_, k) => make(k)));
