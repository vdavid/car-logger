/**
 * The abstract person who sits in the seats, faceless on purpose, and the way a belt runs over them. Meters from the
 * middle of the hips: up is `+y`, ahead `+z`, and `+x` is toward the door for someone on the car's left.
 */
const mix = (a, b, t) => a + (b - a) * t;
const both = (make) => [1, -1].map(make);
const limb = (a, b, ra, rb = ra) => (p) => {
	const ab = b.map((value, k) => value - a[k]);
	const ap = p.map((value, k) => value - a[k]);
	const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
	return Math.hypot(...ap.map((value, k) => value - ab[k] * t)) - mix(ra, rb, t);
};
const egg = (center, radii) => (p) => {
	const q = p.map((value, k) => (value - center[k]) / radii[k]);
	return (Math.hypot(...q) - 1) * Math.min(...radii);
};
const shapes = [
	limb([-0.07, 0, 0], [0.07, 0, 0], 0.112),
	...both((s) => limb([0.045 * s, 0.05, -0.005], [0.065 * s, 0.35, -0.085], 0.108, 0.112)),
	limb([-0.14, 0.415, -0.1], [0.14, 0.415, -0.1], 0.068),
	limb([0, 0.44, -0.1], [0, 0.57, -0.095], 0.05, 0.046),
	egg([0, 0.672, -0.08], [0.08, 0.112, 0.096]),
	...both((s) => limb([0.09 * s, 0, 0.02], [0.115 * s, 0.045, 0.42], 0.08, 0.058)),
	...both((s) => limb([0.115 * s, 0.045, 0.42], [0.115 * s, -0.21, 0.5], 0.056, 0.042)),
	...both((s) => limb([0.195 * s, 0.4, -0.09], [0.235 * s, 0.17, 0.03], 0.052, 0.042)),
	...both((s) => limb([0.235 * s, 0.17, 0.03], [0.115 * s, 0.1, 0.23], 0.041, 0.034))
];
const softness = 0.035;
/** The distance to the skin, with every crease between two shapes filled in softly. */
export function skin(p) {
	let d = Infinity;
	for (const shape of shapes) {
		const next = shape(p);
		const h = Math.max(softness - Math.abs(d - next), 0) / softness;
		d = Math.min(d, next) - (d === Infinity ? 0 : (h * h * softness) / 4);
	}
	return d;
}
const slope = (p) => {
	const g = [0, 1, 2].map((k) => skin(p.map((v, i) => v + (i === k ? 1e-3 : 0))) - skin(p.map((v, i) => v - (i === k ? 1e-3 : 0))));
	const length = Math.hypot(...g) || 1;
	return g.map((v) => v / length);
};

/** Surface nets: one vertex in each cell the skin runs through, one square across each edge it cuts. */
export function person(cell = 0.017) {
	const from = [-0.34, -0.3, -0.24];
	const size = [0.68, 1.14, 0.86].map((s) => Math.ceil(s / cell) + 1);
	const at = (i, j, k) => i + size[0] * (j + size[1] * k);
	const values = new Float32Array(size[0] * size[1] * size[2]);
	for (let k = 0; k < size[2]; k++)
		for (let j = 0; j < size[1]; j++)
			for (let i = 0; i < size[0]; i++) values[at(i, j, k)] = skin([i, j, k].map((n, axis) => from[axis] + n * cell));
	const ids = new Map();
	const positions = [];
	const normals = [];
	const corners = Array.from({ length: 8 }, (_, n) => [n & 1, (n >> 1) & 1, n >> 2]);
	for (let k = 0; k < size[2] - 1; k++)
		for (let j = 0; j < size[1] - 1; j++)
			for (let i = 0; i < size[0] - 1; i++) {
				const inside = corners.map(([a, b, c]) => values[at(i + a, j + b, k + c)] < 0);
				if (inside.every((v) => v === inside[0])) continue;
				let p = [i, j, k].map((n, axis) => from[axis] + (n + 0.5) * cell);
				// Down the slope onto the skin itself.
				for (let step = 0; step < 4; step++) {
					const d = skin(p);
					const n = slope(p);
					p = p.map((v, axis) => v - n[axis] * d);
				}
				ids.set(at(i, j, k), positions.length / 3);
				positions.push(...p);
				normals.push(...slope(p));
			}
	const indices = [];
	for (let k = 1; k < size[2] - 1; k++)
		for (let j = 1; j < size[1] - 1; j++)
			for (let i = 1; i < size[0] - 1; i++)
				for (const axis of [0, 1, 2]) {
					const step = [0, 0, 0];
					step[axis] = 1;
					const here = values[at(i, j, k)] < 0;
					if (here === values[at(i + step[0], j + step[1], k + step[2])] < 0) continue;
					const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
					const cellAt = (a, b) => {
						const n = [i, j, k];
						n[u] -= a;
						n[v] -= b;
						return ids.get(at(...n));
					};
					const [a, b, c, d] = [cellAt(0, 0), cellAt(1, 0), cellAt(1, 1), cellAt(0, 1)];
					indices.push(...(here ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
				}
	return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) };
}

const rounded = (values) => values.map((v) => Math.round(v * 1000) / 1000);
/** Along a way through `points`, `count` places at even distances. */
function even(points, count) {
	const lengths = [0];
	for (let k = 1; k < points.length; k++) lengths.push(lengths[k - 1] + Math.hypot(...points[k].map((v, i) => v - points[k - 1][i])));
	return Array.from({ length: count }, (_, n) => {
		const want = (lengths.at(-1) * n) / (count - 1);
		const k = Math.max(1, lengths.findIndex((l) => l >= want - 1e-9));
		const t = (want - lengths[k - 1]) / (lengths[k] - lengths[k - 1]);
		return points[k].map((v, i) => mix(points[k - 1][i], v, t));
	});
}

/**
 * The belt as `[x, y, z, nx, ny, nz]` places in one line: from the pillar over the shoulder and the chest to the
 * buckle, and across the lap back to the door. `worn` lies on the body, `loose` hangs beside it.
 */
export function belt(count = 40) {
	const across = 16;
	const chest = even([[0.125, 0.52, -0.1], [-0.165, 0.04, 0.09]], count - across - 6);
	const lap = even([[-0.165, 0.04, 0.09], [0.17, 0.04, 0.09]], across);
	const onSkin = (p) => {
		let q = p;
		for (let step = 0; step < 6; step++) {
			const n = slope(q);
			const d = skin(q) - 0.007;
			q = q.map((v, k) => v - n[k] * d);
		}
		return [...q, ...slope(q)];
	};
	// Pulled tight: smoothed over the body's hollows, then never under its skin again.
	const smoothed = (line) => {
		let points = line.map(onSkin);
		for (let round = 0; round < 40; round++)
			points = points.map((p, k) => {
				if (k === 0 || k === points.length - 1) return p;
				const q = p.map((v, i) => (points[k - 1][i] + points[k + 1][i]) / 2);
				return skin(q.slice(0, 3)) < 0.007 ? onSkin(q.slice(0, 3)) : q;
			});
		return points;
	};
	const body = [...smoothed(chest), ...smoothed(lap)];
	const pillar = [0.315, 0.5, -0.24];
	const lead = even([pillar, body[0].slice(0, 3)], 7).slice(0, 6).map((p) => [...p, ...body[0].slice(3)]);
	const worn = [...lead, ...body];
	const loose = even([pillar, [0.275, 0.44, -0.04], [0.262, 0.3, 0.06], [0.262, 0.14, 0.105], [0.258, -0.04, 0.13]], count).map((p) => [...p, -0.45, 0.35, 0.82]);
	return { worn: worn.map(rounded), loose: loose.map(rounded) };
}
