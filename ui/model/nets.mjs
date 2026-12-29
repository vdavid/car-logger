/** Surface nets: a closed mesh around where a function is negative. One vertex per cell its zero runs through. */
export const slopeOf = (f, step = 1e-3) => (p) => {
	const g = [0, 1, 2].map((k) => f(p.map((v, i) => v + (i === k ? step : 0))) - f(p.map((v, i) => v - (i === k ? step : 0))));
	const length = Math.hypot(...g) || 1;
	return g.map((v) => v / length);
};

/**
 * `size` counts the places along each axis, `cell` apart from `from` on. `settle` steps walk each vertex down the slope
 * onto the surface, which suits a smooth true distance; without them, it goes to the middle of where the cell's edges are cut.
 */
export function nets(f, { from, size, cell, settle = 0 }) {
	const at = (i, j, k) => i + size[0] * (j + size[1] * k);
	const values = new Float32Array(size[0] * size[1] * size[2]);
	for (let k = 0; k < size[2]; k++)
		for (let j = 0; j < size[1]; j++)
			for (let i = 0; i < size[0]; i++) values[at(i, j, k)] = f([i, j, k].map((n, axis) => from[axis] + n * cell));
	const slope = slopeOf(f);
	const ids = new Map();
	const positions = [];
	const normals = [];
	const corners = Array.from({ length: 8 }, (_, n) => [n & 1, (n >> 1) & 1, n >> 2]);
	const edges = corners.flatMap((a, n) => corners.slice(n + 1).filter((b) => a.reduce((sum, v, k) => sum + Math.abs(v - b[k]), 0) === 1).map((b) => [a, b]));
	for (let k = 0; k < size[2] - 1; k++)
		for (let j = 0; j < size[1] - 1; j++)
			for (let i = 0; i < size[0] - 1; i++) {
				const value = ([a, b, c]) => values[at(i + a, j + b, k + c)];
				const inside = corners.map((corner) => value(corner) < 0);
				if (inside.every((v) => v === inside[0])) continue;
				let p = [i, j, k].map((n, axis) => from[axis] + (n + 0.5) * cell);
				if (!settle) {
					const cuts = edges.filter(([a, b]) => value(a) < 0 !== value(b) < 0).map(([a, b]) => a.map((v, axis) => v + ((b[axis] - v) * value(a)) / (value(a) - value(b))));
					p = [i, j, k].map((n, axis) => from[axis] + (n + cuts.reduce((sum, cut) => sum + cut[axis], 0) / cuts.length) * cell);
				}
				for (let step = 0; step < settle; step++) {
					const d = f(p);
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
