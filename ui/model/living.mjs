/**
 * What moves and shines besides the doors and the seats: window panes, wipers, and lamps. Works on the placed pieces (`{ label, part, split, mesh }`, meters) before simplifying, and on the
 * finished panes after it.
 */
import { bounds, clip, concat, splitByPiece, weld } from './geometry.mjs';
import { nearestDepth, silhouette, turned, walls } from './solid.mjs';

const sheetsOf = (mesh) => [...splitByPiece(mesh, (_, id) => id).values()].map(weld);
const degrees = Math.PI / 180;

/**
 * One light per entry, for the car's left; `both` mirrors it. `corners` are `[x, y]` as seen from the front or the rear:
 * bottom outer, bottom inner, top inner, top outer. The patch lies on whatever `on` matches there, `out` meters before
 * it. `shape` picks the drawing in `src/car/lamps.ts`. Places and shapes follow David's photos in front, and pictures
 * of the lit 2015 rear lamp behind: three bars, the gaps between them for braking, and the turn signal. Below are the rear fog lamp on the left and the
 * reversing light on the right, as on David's own car. The red strips in the bumper only reflect.
 */
const front = { sign: 1, both: true };
const rear = { sign: -1, both: true };
const square = (x, y, r) => [[x + r, y - r], [x - r, y - r], [x - r, y + r], [x + r, y + r]];
const redLens = /RearFaraGlass/;
const lowest = [[0.735, 0.85], [0.645, 0.85], [0.647, 0.897], [0.741, 0.897]];
export const lamps = [
	{ ...front, name: 'position', shape: 'strip', on: /FrontGabaritGlass/, out: 0.002, corners: [[0.782, 0.289], [0.741, 0.289], [0.739, 0.413], [0.786, 0.413]] },
	{ ...front, name: 'low', shape: 'projector', on: /FrontFaraBody|FrontFaraReflectors/, flat: true, out: 0.004, corners: square(0.65, 0.823, 0.041) },
	{ ...front, name: 'high', shape: 'projector', on: /FrontFaraBody|FrontFaraReflectors/, flat: true, out: 0.004, corners: square(0.7145, 0.825, 0.023) },
	{ ...front, name: 'turn-front', shape: 'ribs', on: /FrontFaraReflectors/, out: 0.006, corners: [[0.588, 0.75], [0.478, 0.715], [0.535, 0.787], [0.588, 0.835]] },
	{ ...front, name: 'fog-front', shape: 'projector', on: /FrontLampLowGlass/, flat: true, out: 0.004, corners: square(0.509, 0.3485, 0.044) },
	{ ...front, name: 'turn-mirror', shape: 'strip', on: /CarBody/, node: 'door-f', out: 0.0015, corners: [[0.955, 1.052], [0.775, 1.032], [0.775, 1.044], [0.957, 1.066]] },
	...[[0.997, 1.02, 0.647, 0.738], [1.066, 1.09, 0.642, 0.722], [1.136, 1.158, 0.637, 0.7]].map(([y0, y1, x0, x1], k) => ({
		...rear, name: 'tail', id: k, shape: 'bar', on: redLens, out: 0.002, corners: [[x1, y0], [x0, y0], [x0, y1], [x1 - 0.006, y1]]
	})),
	...[[1.024, 1.062, 0.645, 0.733], [1.094, 1.132, 0.64, 0.713]].map(([y0, y1, x0, x1], k) => ({
		...rear, name: 'brake', id: k, shape: 'ribs', on: redLens, out: 0.002, corners: [[x1, y0], [x0, y0], [x0, y1], [x1 - 0.008, y1]]
	})),
	{ ...rear, name: 'turn-rear', shape: 'ribs', on: redLens, out: 0.002, corners: [[0.742, 0.909], [0.648, 0.909], [0.65, 0.966], [0.738, 0.966]] },
	// The lowest field: the car has one reversing light, on its right, and one rear fog lamp, in the red field on its left.
	{ ...rear, both: false, side: -1, name: 'reverse', shape: 'ribs', on: redLens, out: 0.002, corners: lowest },
	{ ...rear, both: false, name: 'fog-rear', shape: 'ribs', on: redLens, out: 0.002, corners: lowest },
	{ ...rear, both: false, name: 'stop', shape: 'bar', on: /RearStopGlass/, node: 'tailgate', out: 0.002, corners: [[0.132, 1.4385], [-0.132, 1.4385], [-0.132, 1.4535], [0.132, 1.4535]] }
];

/** A grid laid over the car's surface, with `uvs` from its bottom outer corner. It faces the way its lamp shines. */
function patch({ corners, sign, flat, out }, skin, side) {
	const [across, up] = flat ? [2, 2] : [12, 6];
	const [a, b, c, d] = corners;
	const middle = [0, 1].map((k) => (a[k] + b[k] + c[k] + d[k]) / 4);
	const depth = (x, y) => nearestDepth(skin, x * side, y) * sign;
	const positions = [];
	const uvs = [];
	const indices = [];
	for (let j = 0; j <= up; j++)
		for (let i = 0; i <= across; i++) {
			const [u, v] = [i / across, j / up];
			const [x, y] = [0, 1].map((k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v);
			positions.push(x * side, y, (flat ? depth(...middle) : depth(x, y)) + out * sign);
			uvs.push(u, v);
			if (i === across || j === up) continue;
			const at = j * (across + 1) + i;
			const [p, q, r, s] = [at, at + 1, at + across + 2, at + across + 1];
			indices.push(...(sign * side < 0 ? [p, q, r, p, r, s] : [p, r, q, p, s, r]));
		}
	const normals = positions.map((_, k) => (k % 3 === 2 ? sign : 0));
	return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), indices: Uint32Array.from(indices) };
}

/** `{ name, node, shape, mesh }` per light; `node` is the part it moves with. */
export function lampPatches(pieces, list = lamps) {
	return list.flatMap((lamp) =>
		(lamp.both ? [1, -1] : [lamp.side ?? 1]).map((side) => {
			const xs = lamp.corners.map(([x]) => x * side);
			const ys = lamp.corners.map(([, y]) => y);
			const near = 0.03;
			const box = [[1, 0, 0, Math.max(...xs) + near], [-1, 0, 0, near - Math.min(...xs)], [0, 1, 0, Math.max(...ys) + near], [0, -1, 0, near - Math.min(...ys)], [0, 0, -lamp.sign, 0]];
			const under = pieces.filter(({ label }) => lamp.on.test(label)).map(({ mesh }) => weld(clip(mesh, box).inside));
			const skin = silhouette(under, { u: 0, v: 1, depth: 2, sign: lamp.sign });
			const letter = side > 0 ? 'l' : 'r';
			const sided = lamp.both || lamp.name === 'reverse' || lamp.name === 'fog-rear';
			return {
				name: ['lamp', lamp.name, sided ? letter : null, lamp.id].filter((word) => word != null).join('-'),
				node: lamp.node?.endsWith('-f') ? lamp.node + letter : lamp.node,
				shape: lamp.shape,
				mesh: patch(lamp, skin, side)
			};
		})
	);
}

/** Splits the wipers off: `{ name, origin, hinge, openAngle, mesh }`, resting as in the source. */
export function wipers(pieces) {
	const rest = [];
	const found = [];
	for (const piece of pieces) {
		const kind = /Dvorniki$/.test(piece.label) ? 'front' : /ZadniyDvornik$/.test(piece.label) ? 'rear' : null;
		if (!kind) {
			rest.push(piece);
			continue;
		}
		const groups = Map.groupBy(sheetsOf(piece.mesh), (sheet) => {
			const { min, max } = bounds([sheet]);
			// Both arms reach from their pivot on the left toward the car's right, one behind the other.
			return kind === 'rear' ? 'rear' : (min[0] + max[0]) / 2 > -0.1 ? 'left' : 'right';
		});
		for (const [name, sheets] of groups) {
			const mesh = concat(sheets);
			found.push({ name: `wiper-${name}`, mesh, ...pivots[name] });
		}
	}
	return { rest, found };
}
const pivots = {
	// Fitted so the blades stay within a few millimeters of the curved glass all the way.
	left: { origin: [0.47, 1.055, 1.375], hinge: [0.0589, 0.9008, 0.4303], openAngle: -80 * degrees },
	right: { origin: [0.16, 1.065, 1.43], hinge: [0.0193, 0.8866, 0.4621], openAngle: -84 * degrees },
	rear: { origin: [0, 1.178, -2.15], hinge: [-0.0176, 0.5728, -0.8195], openAngle: -140 * degrees }
};

/** The upright lamps of the 2015 nose are shorter: above them the slot is black. */
export function shortLamps(pieces) {
	const top = 0.425;
	return pieces.flatMap((piece) => {
		if (/Lamp02|LampLeg02/.test(piece.label)) return [];
		if (!/FrontGabarit(Glass|Refl)/.test(piece.label)) return [piece];
		const { inside, outside } = clip(piece.mesh, [[0, 1, 0, top]]);
		const lamp = { ...piece, mesh: weld(inside) };
		return /Refl/.test(piece.label) ? [lamp] : [lamp, { ...piece, part: 'trim', mesh: weld(outside) }];
	});
}

/** The cut edge along a pane's top, a thin bright line that shows how far a clear one is down. */
export function paneEdge(mesh, side) {
	const seen = silhouette([mesh], { u: 2, v: 1, depth: 0, sign: side });
	const line = [];
	const step = Math.round(0.03 / seen.cell);
	for (let i = 0; i < seen.w; i += step) {
		let j = seen.h - 1;
		while (j >= 0 && seen.near[j * seen.w + i] === -Infinity) j--;
		if (j >= 0) line.push([side * (seen.near[j * seen.w + i] + 0.002), seen.v0 + (j + 0.5) * seen.cell, seen.u0 + (i + 0.5) * seen.cell]);
	}
	const down = ([x, y, z]) => [x + side * 0.0015, y - 0.0065, z];
	const pairs = line.slice(1).map((p, k) => (side > 0 ? [p, line[k]] : [line[k], p]));
	return walls(pairs, down);
}

/**
 * How a pane slides: along its own curve, which is a circle seen from the front, so it stays in its slot. Turning by
 * `openAngle` around the circle's middle takes it just below the slot.
 */
export function paneTravel(mesh, side) {
	const { positions } = mesh;
	// Least squares for x² + y² = 2ax + 2by + c.
	const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
	const { min } = bounds([mesh]);
	const middleX = Math.abs(min[0]);
	for (let v = 0; v < positions.length; v += 3) {
		const [x, y] = [positions[v] * side - middleX, positions[v + 1] - 1.3];
		const row = [2 * x, 2 * y, 1, x * x + y * y];
		for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m[i][j] += row[i] * row[j];
	}
	for (let i = 0; i < 3; i++) {
		const best = m.slice(i).reduce((top, row, k) => (Math.abs(row[i]) > Math.abs(m[top][i]) ? k + i : top), i);
		[m[i], m[best]] = [m[best], m[i]];
		for (let k = 0; k < 3; k++) if (k !== i) m[k] = m[k].map((value, j) => value - (m[k][i] / m[i][i]) * m[i][j]);
	}
	const [a, b] = [m[0][3] / m[0][0], m[1][3] / m[1][1]];
	const { max } = bounds([mesh]);
	const origin = [(a + middleX) * side, b + 1.3, (min[2] + max[2]) / 2];
	const hinge = [0, 0, -side];
	const points = Array.from({ length: positions.length / 3 }, (_, v) => [...positions.subarray(v * 3, v * 3 + 3)]);
	// The slot's height along the car: the pane's lowest point in each stretch.
	const stretch = (z) => Math.round((z - min[2]) / 0.05);
	const slot = new Map();
	for (const [, y, z] of points) slot.set(stretch(z), Math.min(slot.get(stretch(z)) ?? Infinity, y));
	const low = (z) => Math.min(...[-1, 0, 1].map((k) => slot.get(stretch(z) + k) ?? Infinity));
	const top = Math.max(...slot.values());
	let openAngle = 0;
	const hidden = (angle) => points.every((p) => turned(p, origin, hinge, angle)[1] < Math.min(top, low(p[2]) + 0.004));
	while (!hidden(openAngle)) if ((openAngle += 0.002) > 1) throw new Error('A pane finds no way down');
	return { origin, hinge, openAngle };
}

/** The left lamp's lowest field is red also while its fog lamp is off: a red film just under the lamp's own patch. */
export function fogLens(pieces) {
	const film = { ...lamps.find(({ name }) => name === 'fog-rear'), out: 0.0008 };
	const [x0, y0, x1, y1] = [0.638, 0.843, 0.748, 0.904];
	return lampPatches(pieces, [{ ...film, corners: [[x1 - 0.004, y0], [x0, y0], [x0 + 0.002, y1], [x1, y1]] }])[0].mesh;
}

/** The two small lamps over the license plate, on the tailgate. */
export const plateLamps = [0.13, -0.13].map((x) => [x, 0.868, -2.2]);
