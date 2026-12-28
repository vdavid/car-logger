/**
 * David's own rims, drawn after his photos, in place of the source's ten even spokes: `summer` is silver Toyota covers
 * over dark ten-spoke alloys, `winter` silver alloys with five wide spokes.
 *
 * A rim is drawn once, seen from outside: `[a, b, w]` is right, up, and toward the viewer, in rim radii, with w = 0 at
 * the rim's lip. All four wheels share that one mesh, so a second set costs little. Angles are clockwise from the top.
 */
import earcut from 'earcut';
import { bounds, clip, concat, warp } from './geometry.mjs';

/** The source's rim radius; it turns millimeters into rim radii. */
const radiusMm = 261.5;
const mm = 1 / radiusMm;
const rad = Math.PI / 180;
const polar = (angle, r) => [r * Math.sin(angle * rad), r * Math.cos(angle * rad)];
const turn = ([x, y], angle) => {
	const [c, s] = [Math.cos(angle * rad), Math.sin(angle * rad)];
	return [x * c + y * s, y * c - x * s];
};
const smooth = (from, to, x) => {
	const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
const five = [0, 1, 2, 3, 4].map((k) => k * 72);
const arc = (from, to, r, steps) =>
	Array.from({ length: steps + 1 }, (_, i) => polar(from + ((to - from) * i) / steps, r));
const circle = ([x, y], r, steps = 28) => arc(0, 360, r, steps).slice(1).map(([a, b]) => [a + x, b + y]);

/** Collects triangles with their own normals; `weld` in the build merges what's equal. */
function sheet() {
	const positions = [];
	const normals = [];
	const indices = [];
	return {
		vertex(p, n) {
			const length = Math.hypot(...n) || 1;
			positions.push(...p);
			normals.push(...n.map((value) => value / length));
			return positions.length / 3 - 1;
		},
		quad: (a, b, c, d) => indices.push(a, b, c, a, c, d),
		triangle: (a, b, c) => indices.push(a, b, c),
		mesh: () => ({
			positions: Float32Array.from(positions),
			normals: Float32Array.from(normals),
			indices: Uint32Array.from(indices)
		})
	};
}

/** Turns `[r, w]` points (from the outside in, so it faces the viewer) around the axle. */
function lathe(profile, { from = 0, to = 360, steps = 96 } = {}) {
	const out = sheet();
	for (let i = 1; i < profile.length; i++) {
		const [[r0, w0], [r1, w1]] = [profile[i - 1], profile[i]];
		const flat = ([ax, aw], [bx, bw]) => {
			const length = Math.hypot(bx - ax, bw - aw) || 1;
			return [(bw - aw) / length, (ax - bx) / length];
		};
		const own = flat(profile[i - 1], profile[i]);
		// Gentle bends are round, sharp ones are edges.
		const at = (j) => {
			if (j < 1 || j >= profile.length - 1) return own;
			const [p, q] = [flat(profile[j - 1], profile[j]), flat(profile[j], profile[j + 1])];
			return p[0] * q[0] + p[1] * q[1] > 0.75 ? [p[0] + q[0], p[1] + q[1]] : own;
		};
		const [n0, n1] = [at(i - 1), at(i)];
		let last;
		for (let s = 0; s <= steps; s++) {
			const [x, y] = polar(from + ((to - from) * s) / steps, 1);
			const ring = [
				out.vertex([x * r0, y * r0, w0], [x * n0[0], y * n0[0], n0[1]]),
				out.vertex([x * r1, y * r1, w1], [x * n1[0], y * n1[0], n1[1]])
			];
			if (last) out.quad(last[0], ring[0], ring[1], last[1]);
			last = ring;
		}
	}
	return facing(out.mesh());
}

/** Turns triangles that disagree with their normals around. */
function facing(mesh) {
	const { positions: p, normals: n, indices } = mesh;
	for (let t = 0; t < indices.length; t += 3) {
		const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
		const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]);
		const v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
		const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const agrees = [0, 1, 2].reduce((sum, k) => sum + cross[k] * (n[a + k] + n[b + k] + n[c + k]), 0);
		if (agrees < 0) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
	}
	return mesh;
}

const area = (points) =>
	points.reduce((sum, [x, y], i) => {
		const [x1, y1] = points[(i + 1) % points.length];
		return sum + (x * y1 - x1 * y) / 2;
	}, 0);

/** Splits an outline's long edges, so a surface has enough points to bend. */
const dense = (points, step) =>
	points.flatMap(([x, y], i) => {
		const [x1, y1] = points[(i + 1) % points.length];
		const n = Math.max(1, Math.ceil(Math.hypot(x1 - x, y1 - y) / step));
		return Array.from({ length: n }, (_, k) => [x + ((x1 - x) * k) / n, y + ((y1 - y) * k) / n]);
	});

/** Each point's outward normals toward its two edges; the same one twice where the outline is round. */
function sides(points) {
	const edge = points.map(([x, y], i) => {
		const [x1, y1] = points[(i + 1) % points.length];
		const length = Math.hypot(x1 - x, y1 - y) || 1;
		return [(y1 - y) / length, (x - x1) / length];
	});
	return points.map((_, i) => {
		const [before, after] = [edge.at(i - 1), edge[i]];
		const cos = before[0] * after[0] + before[1] * after[1];
		const middle = [before[0] + after[0], before[1] + after[1]];
		// How far a corner moves when its edges move by one, kept short at sharp tips.
		const k = 1 / Math.max(0.35, 1 + cos);
		const move = [middle[0] * k, middle[1] * k];
		return cos > 0.86 ? { before: middle, after: middle, move } : { before, after, move };
	});
}

/**
 * A plate with this outline: a face at w = 0, a bevel around it, and walls going back.
 * `spread` leans the walls outward; `holes` go all the way through.
 */
function plate(outline, { holes = [], bevel = 3 * mm, depth = 25 * mm, spread = 0.01, step = 0.05 } = {}) {
	const out = sheet();
	const loops = [outline, ...holes].map((loop, i) => {
		const round = area(loop) > 0 === (i === 0) ? loop : [...loop].reverse();
		return dense(round, step);
	});
	const rings = loops.map((points, i) => {
		const lean = i === 0 ? spread : 0;
		const side = sides(points);
		const at = (d, w) => points.map(([x, y], k) => [x + side[k].move[0] * d, y + side[k].move[1] * d, w]);
		return { side, levels: [at(-bevel, 0), at(0, -bevel), at(lean, -depth)] };
	});
	const face = rings.flatMap(({ levels }) => levels[0]);
	const starts = [];
	rings.slice(0, -1).reduce((sum, { levels }) => (starts.push(sum + levels[0].length), starts.at(-1)), 0);
	const ids = face.map((p) => out.vertex(p, [0, 0, 1]));
	const triangles = earcut(face.flatMap(([x, y]) => [x, y]), starts);
	split(triangles, face, step, (p) => ids.push(out.vertex(p, [0, 0, 1])) - 1).forEach((t) =>
		out.triangle(...t.map((k) => ids[k]))
	);
	for (const { side, levels } of rings)
		for (const [upper, lower] of [[levels[0], levels[1]], [levels[1], levels[2]]])
			for (let i = 0; i < upper.length; i++) {
				const j = (i + 1) % upper.length;
				const run = Math.hypot(lower[i][0] - upper[i][0], lower[i][1] - upper[i][1]);
				const drop = upper[i][2] - lower[i][2];
				const normal = ([x, y]) => {
					const length = Math.hypot(x, y) || 1;
					return [(x / length) * drop, (y / length) * drop, run];
				};
				const [n0, n1] = [normal(side[i].after), normal(side[j].before)];
				out.quad(out.vertex(upper[i], n0), out.vertex(lower[i], n0), out.vertex(lower[j], n1), out.vertex(upper[j], n1));
			}
	return facing(out.mesh());
}

/** Halves edges longer than `step` until none is left; neighbors halve a shared edge alike, so nothing gaps. */
function split(flat, points, step, add) {
	let list = [];
	for (let t = 0; t < flat.length; t += 3) list.push([flat[t], flat[t + 1], flat[t + 2]]);
	for (let round = 0; round < 8; round++) {
		const middles = new Map();
		const middle = (a, b) => {
			const [p, q] = [points[a], points[b]];
			if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= step * 1.01) return null;
			const key = a < b ? `${a}/${b}` : `${b}/${a}`;
			if (!middles.has(key)) {
				const m = [0, 1, 2].map((k) => (p[k] + q[k]) / 2);
				points.push(m);
				middles.set(key, add(m));
			}
			return middles.get(key);
		};
		list = list.flatMap(([a, b, c]) => {
			const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
			const cut = [a, ab, b, bc, c, ca].filter((k) => k !== null);
			if (cut.length === 3) return [[a, b, c]];
			if (cut.length === 6) return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
			// Start the fan at a new point, so no triangle is flat.
			const first = cut.indexOf([ab, bc, ca].find((k) => k !== null));
			const fan = [...cut.slice(first), ...cut.slice(0, first)];
			return fan.slice(2).map((k, i) => [fan[0], fan[i + 1], k]);
		});
		if (middles.size === 0) break;
	}
	return list;
}

/** A round wire along `[a, b]` points around a closed loop. */
function wire(points, radius, steps = 6) {
	const out = sheet();
	const side = sides(points);
	const rings = points.map(([x, y], i) => {
		const [nx, ny] = side[i].move;
		return Array.from({ length: steps + 1 }, (_, s) => {
			const t = (s / steps) * Math.PI;
			const [c, h] = [Math.cos(t), Math.sin(t)];
			return out.vertex([x + nx * radius * c, y + ny * radius * c, h * radius], [nx * c, ny * c, h]);
		});
	});
	rings.forEach((ring, i) => {
		const next = rings[(i + 1) % rings.length];
		for (let s = 0; s < steps; s++) out.quad(ring[s], ring[s + 1], next[s + 1], next[s]);
	});
	return facing(out.mesh());
}

/** Cuts a mesh along a grid and keeps it all, so a flat face has points to bend at. */
const refine = (mesh, step) =>
	Array.from({ length: Math.ceil(2 / step) + 1 }, (_, i) => -1 + i * step)
		.flatMap((d) => [[1, 0, 0, d], [0, 1, 0, d]])
		.reduce((whole, plane) => {
			const { inside, outside } = clip(whole, [plane]);
			return { ...inside, indices: Uint32Array.from([...inside.indices, ...outside.indices]) };
		}, mesh);

const lift = (mesh, height) =>
	warp(mesh, ([a, b, w]) => [a, b, w + (typeof height === 'number' ? height : height(a, b))]);
/**
 * `lift`, with sharp edges around `regions` (outlines as for `clip`): each side of an edge gets its own normals, which
 * also keeps simplifying from eating into the edge.
 */
function creased(mesh, regions, height) {
	const cut = [];
	let rest = mesh;
	for (const region of regions) {
		const { inside, outside } = clip(rest, region);
		cut.push(inside);
		rest = outside;
	}
	return concat(
		[...cut, rest].map((piece) => {
			const lifted = lift(piece, height);
			const normals = Float32Array.from(lifted.normals);
			const { positions: p, indices } = piece;
			const h = 1e-4;
			const largest = new Float32Array(p.length / 3);
			for (let t = 0; t < indices.length; t += 3) {
				const corners = [0, 1, 2].map((k) => indices[t + k] * 3);
				const middle = [0, 1].map((k) => corners.reduce((sum, v) => sum + p[v + k] / 3, 0));
				const size = Math.abs(area(corners.map((v) => [p[v], p[v + 1]])));
				for (const v of corners) {
					// The face only: walls and bevels know their own.
					if (piece.normals[v + 2] < 0.9999 || size <= largest[v / 3]) continue;
					largest[v / 3] = size;
					// The slope a little inside its largest triangle, so a point on an edge gets its own side's.
					const [a, b] = [0, 1].map((k) => p[v + k] + (middle[k] - p[v + k]) * 0.15);
					const slope = [height(a - h, b) - height(a + h, b), height(a, b - h) - height(a, b + h), 2 * h];
					const length = Math.hypot(...slope);
					slope.forEach((n, k) => (normals[v + k] = n / length));
				}
			}
			return { ...lifted, normals };
		})
	);
}
const spin = (mesh, angle) => {
	const about = (from) => {
		const to = new Float32Array(from.length);
		for (let v = 0; v < from.length; v += 3) to.set([...turn([from[v], from[v + 1]], angle), from[v + 2]], v);
		return to;
	};
	return { ...mesh, positions: about(mesh.positions), normals: about(mesh.normals) };
};
const ellipse = ([x, y], [rx, ry], steps = 40) => circle([0, 0], 1, steps).map(([a, b]) => [x + a * rx, y + b * ry]);
/** A dark well behind a hole, so a hole looks deep whatever is behind it. */
const well = ([x, y], r, depth) => warp(lathe([[r, 0], [r * 0.9, -depth], [0, -depth]], { steps: 24 }), ([a, b, w]) => [a + x, b + y, w]);
/** A wheel bolt's head: six flats and a beveled top. */
const bolt = (center, r) => plate(circle(center, r, 6), { bevel: 2 * mm, depth: 14 * mm, spread: 0 });

/** The tire side of any rim: its lip, then the barrel going in under the car. */
const barrel = (inner) => [[1, -10 * mm], [1, -1 * mm], [0.99, 0.5 * mm], [0.968, 0], [0.96, -3 * mm], ...inner];

function summer() {
	// Cover, measured on the photo turned face-on. Five pairs: a long blade that runs past the bolt hole to the hub, and
	// 31.5° before it a short one that ends at the hole.
	const shortAt = -31.5;
	const holeAt = -52;
	const valveAt = 159;
	const phase = -14;
	const crown = (a, b) => (7 - 9 * (a * a + b * b)) * mm;
	const long = [[-0.17, 0.1], [0, 0.1], [0.036, 0.972], [-0.036, 0.972]];
	const short = [[-0.045, 0.35], [0.068, 0.31], [0.034, 0.972], [-0.034, 0.972]];
	const silver = [];
	const dark = [];
	const blade = { bevel: 4 * mm, depth: 22 * mm, spread: 0.012 };
	const holes = five.map((k) => polar(k + holeAt, 0.268));
	for (const k of five) {
		silver.push(lift(plate(long.map((p) => turn(p, k)), blade), crown));
		silver.push(lift(plate(short.map((p) => turn(p, k + shortAt)), blade), crown));
		// Between the pairs the rim's band is wide and level; inside a pair it scoops inward.
		const [from, to] = [k, k + 72 + shortAt];
		const inner = arc(to, from, 0.77, 14);
		// One band leaves room for the valve.
		if (k === 144) {
			const [bandFrom, bandTo] = [(valveAt - 4.6 - from) / (to - from), (valveAt + 4.6 - from) / (to - from)];
			const bite = arc(90, -90, 0.062, 10).map(([x, y]) => turn([x, 0.77 + y], valveAt));
			inner.splice(Math.ceil((1 - bandTo) * 14), Math.floor((bandTo - bandFrom) * 14) + 1, ...bite);
		}
		silver.push(lift(plate([...arc(from, to, 0.968, 14), ...inner], { bevel: 1.5 * mm, depth: 16 * mm, spread: 0 }), -5 * mm));
		silver.push(
			lathe(
				[[0.968, -4 * mm], [0.93, -7 * mm], [0.87, -13 * mm], [0.81, -21 * mm], [0.76, -31 * mm], [0.755, -40 * mm]],
				{ from: k + shortAt, to: k, steps: 10 }
			)
		);
	}
	silver.push(lift(plate(circle([0, 0], 0.4, 60), { holes: holes.map((p) => circle(p, 0.072)), bevel: 3 * mm, depth: 18 * mm }), -2 * mm));
	silver.push(lathe([[1, -10 * mm], [1, -2 * mm], [0.99, 0], [0.962, 0], [0.955, -6 * mm]]));
	for (const p of holes) dark.push(lift(well(p, 0.0705, 30 * mm), -4 * mm));
	const cap = lathe([[0.112, 0], [0.112, 11 * mm], [0.106, 12.5 * mm], [0.098, 11 * mm]], { steps: 40 });
	const capFace = lathe([[0.1, 10.5 * mm], [0, 10.5 * mm]], { steps: 40 });
	// Toyota's three ellipses.
	const emblem = [
		wire(ellipse([0, 0], [0.086, 0.06]), 0.0085),
		wire(ellipse([0, 0.02], [0.05, 0.0245]), 0.0065),
		wire(ellipse([0, 0.001], [0.0225, 0.056]), 0.0065)
	].map((m) => lift(m, 10.5 * mm));
	const valve = lift(well(polar(valveAt, 0.8), 0.018, -12 * mm), -24 * mm);

	// The alloy under it: ten curved spokes, gray and mostly in shade.
	const alloy = [lathe(barrel([[0.93, -14 * mm], [0.89, -26 * mm], [0.86, -70 * mm], [0.84, -170 * mm]]))];
	const spoke = [[-0.075, 0.2], [0.075, 0.2], [0.05, 0.5], [0.06, 0.9], [-0.06, 0.9], [-0.05, 0.5]];
	for (const k of five) for (const at of [-15.5, 22])
		alloy.push(lift(plate(spoke.map((p) => turn(p, k + at)), { bevel: 5 * mm, depth: 24 * mm, step: 0.1 }), -34 * mm));
	alloy.push(lift(plate(circle([0, 0], 0.36, 40), { depth: 30 * mm, step: 0.2 }), -36 * mm));
	return {
		phase,
		parts: { rim: [...silver, cap], bezel: [capFace], chrome: emblem, trim: [...dark, valve], alloy }
	};
}

function winter() {
	const phase = 14;
	// Two straight edges per spoke, rounded into the next spoke's.
	const outline = five.flatMap((k) => {
		const spoke = [[-0.15, 0.52], [-0.145, 0.7], [-0.122, 0.965], [-0.05, 0.98], [0.05, 0.98], [0.122, 0.965], [0.145, 0.7], [0.15, 0.52]];
		const [start, end] = [spoke.at(-1), turn(spoke[0], 72)];
		const deepest = polar(36, 0.235);
		const fillet = Array.from({ length: 9 }, (_, i) => {
			const t = (i + 1) / 10;
			return [0, 1].map((n) => (1 - t) ** 2 * start[n] + 2 * t * (1 - t) * deepest[n] + t * t * end[n]);
		});
		return [...spoke, ...fillet].map((p) => turn(p, k));
	});
	const bolts = five.map((k) => polar(k, 0.25));
	// A scoop in each spoke's clockwise side: its upper edge is sharp, and it fades toward the hub.
	const scoopEdge = { at: 0.5175, slope: 0.75, width: 0.02 };
	const scoopBands = five.map((k) => {
		const length = Math.hypot(1, scoopEdge.slope);
		const plane = ([x, y], d) => [...turn([x, y], k), 0, d];
		const across = [-scoopEdge.slope / length, 1 / length];
		return [
			plane(across, scoopEdge.at / length),
			plane(across.map((n) => -n), scoopEdge.width - scoopEdge.at / length),
			plane([-1, 0], 0.11),
			plane([1, 0], 0.3)
		];
	});
	const height = (a, b) => {
		const r = Math.hypot(a, b);
		const nearest = Math.round(Math.atan2(a, b) / rad / 72) * 72;
		const [x, y] = turn([a, b], -nearest);
		const below = (scoopEdge.at - y + x * scoopEdge.slope) / Math.hypot(1, scoopEdge.slope);
		const scoop = Math.min(1, Math.max(0, below / scoopEdge.width)) * (1 - smooth(0.06, 0.24, below)) * smooth(-0.11, 0.02, x);
		// The spokes' shoulders fall off a little, so their faces catch the light in three planes.
		const shoulder = smooth(0.085, 0.15, Math.abs(x)) * smooth(0.4, 0.55, y);
		return (2 - 13 * (1 - smooth(0.15, 0.85, r)) - 7 * scoop - 3 * shoulder) * mm;
	};
	const holes = bolts.map((p) => circle(p, 0.068));
	const rim = [
		creased(
			refine(plate(outline, { holes, bevel: 3.5 * mm, depth: 32 * mm, spread: 0.03, step: 0.05 }), 0.03),
			scoopBands,
			height
		),
		lathe(barrel([[0.93, -8 * mm], [0.88, -20 * mm], [0.82, -38 * mm], [0.77, -58 * mm], [0.755, -72 * mm]])),
		lathe([[0.15, -10 * mm], [0.148, -2 * mm], [0.138, 0], [0.1, 1.5 * mm], [0.05, 2.5 * mm], [0, 2.8 * mm]], { steps: 40 })
	];
	return {
		phase,
		parts: {
			rim,
			chrome: bolts.map((p) => lift(bolt(p, 0.042), -20 * mm)),
			trim: [
				lathe([[0.755, -72 * mm], [0.75, -90 * mm], [0.75, -170 * mm]]),
				...bolts.map((p) => lift(well(p, 0.0665, 16 * mm), -14 * mm)),
				lift(well(polar(256, 0.8), 0.02, -30 * mm), -50 * mm)
			]
		}
	};
}

/** Takes placed pieces, and swaps the source's rims for `wheels`: meshes to repeat, each with its places. */
export function rims(pieces) {
	const isRim = ({ label }) => /\/ (Rim|RimBolts|nipel)\d?$/.test(label);
	const wheels = pieces
		.filter(({ label }) => /\/ Rim\d?$/.test(label))
		.map(({ mesh }) => {
			const { min, max } = bounds([mesh]);
			const left = max[0] > 0;
			return {
				name: `${max[2] > 0 ? 'f' : 'r'}${left ? 'l' : 'r'}`,
				left,
				radius: (max[1] - min[1]) / 2,
				center: [left ? max[0] : min[0], (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
			};
		});
	const repeated = [];
	for (const [season, { phase, parts }] of Object.entries({ summer: summer(), winter: winter() }))
		for (const [part, meshes] of Object.entries(parts)) {
			const { radius } = wheels[0];
			const flat = spin(concat(meshes), phase);
			// Right, up, and out become the car's back, up, and left. The right side's wheels are turned, not mirrored.
			const swap = (from, k) => Float32Array.from(from, (_, i) => [from[i - (i % 3) + 2], from[i - (i % 3) + 1], -from[i - (i % 3)]][i % 3] * k);
			repeated.push({
				name: `${part}-${season}`,
				part,
				mesh: { positions: swap(flat.positions, radius), normals: swap(flat.normals, 1), indices: flat.indices },
				places: wheels.map((wheel) => ({
					name: wheel.name,
					matrix: [wheel.left ? 1 : -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, wheel.left ? 1 : -1, 0, ...wheel.center, 1]
				}))
			});
		}
	return { pieces: pieces.filter((piece) => !isRim(piece)), repeated };
}
