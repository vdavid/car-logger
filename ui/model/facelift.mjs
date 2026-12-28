/**
 * Turns the 2012 Prius v into a 2015–2019 Prius Plus, after Toyota's press photos of the facelift. Works on pieces
 * already in meters (front toward +z): a smooth warp moves everything in its way together, so panels keep meeting,
 * and black areas are cut out of the paint along straight lines. Each step names what the photos show.
 */
import { clip, splitByPiece, warp } from './geometry.mjs';

/** The nose reaches 3 cm further than the 2012 one. */
export const extraNoseM = 0.03;

const smooth = (from, to, x) => {
	const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
	return t * t * (3 - 2 * t);
};

function reshape([x, y, z]) {
	const side = Math.sign(x);
	// The headlights' inner tips reach further toward the badge, closing in on the grille's ends.
	const across = (Math.abs(x) - 0.52) / (Math.abs(x) < 0.52 ? 0.05 : 0.16);
	const tip = Math.exp(-(across ** 2) - ((y - 0.745) / 0.09) ** 2) * smooth(1.6, 1.95, z);
	return [x - side * 0.045 * tip, y - 0.008 * tip, z + extraNoseM * smooth(1.95, 2.3, z)];
}

/** Half-planes of a convex outline in front view, `[x, y]` counterclockwise, for the car's left; mirrored for its right. */
function outline(points, side) {
	return points.map(([x0, y0], i) => {
		const [x1, y1] = points[(i + 1) % points.length];
		const [nx, ny] = [y1 - y0, x0 - x1];
		const length = Math.hypot(nx, ny);
		return [(nx / length) * side, ny / length, 0, (nx * x0 + ny * y0) / length];
	});
}
const ahead = [0, 0, -1, -1.85];

// The lower grille became one black trapezoid from fog lamp to fog lamp, with the plate on it.
const lowerGrille = [[[-0.64, 0.225], [0.64, 0.225], [0.685, 0.3], [0.56, 0.57], [-0.56, 0.57], [-0.685, 0.3]]];
// Black slots hook up from the upright daytime lights toward the headlights.
const lightSlots = [
	[[0.735, 0.265], [0.805, 0.265], [0.82, 0.54], [0.735, 0.54]],
	[[0.745, 0.54], [0.805, 0.54], [0.778, 0.63], [0.768, 0.635]]
];
const blackInFront = [
	...lowerGrille.map((points) => outline(points, 1)),
	...lightSlots.flatMap((points) => [outline(points, 1), outline(points, -1)])
].map((planes) => [...planes, ahead]);
// The rear bumper ends in a black diffuser.
const diffuser = [[0, 1, 0, 0.335], [0, 0, 1, -1.95]];

const parts = {
	// Dark headlight housings around bright projectors; the 2012 ones are chrome all over.
	'FrontFaraBody': 'bezel',
	// No chrome bar across the upper grille.
	'RadiatorGrilChrome': 'trim'
};

/** Takes and returns `{ label, part, split, mesh }`. */
export function facelift(pieces) {
	const out = [];
	for (const piece of pieces) {
		const group = piece.label.split(' / ')[1];
		// The rear badge reads PRIUS+ in Europe: the "v" and its blue half go.
		if (group === 'PriusLogo2') continue;
		let mesh = warp(piece.mesh, reshape);
		// A more prominent badge on the nose.
		if (/^ToyotaEmblem/.test(group))
			mesh = warp(mesh, ([x, y, z]) => (z > 0 ? [x * 1.15, 0.775 + (y - 0.775) * 1.15, z + 0.004] : [x, y, z]));
		if (group === 'PriusLogo1') mesh = splitByPiece(mesh, ([x]) => (x > 0.48 ? 'PRIUS' : 'v')).get('PRIUS');
		const part = parts[group] ?? piece.part;
		if (group === 'CarBody') {
			let rest = mesh;
			for (const planes of [...blackInFront, diffuser]) {
				const cut = clip(rest, planes);
				out.push({ ...piece, part: 'trim', mesh: cut.inside });
				rest = cut.outside;
			}
			out.push({ ...piece, mesh: rest });
		} else if (group === 'RearFaraGlass') {
			// Red over clear; the 2012 lamps are clear all the way.
			const { inside, outside } = clip(mesh, [[0, -1, 0, -0.985]]);
			out.push({ ...piece, part: 'lens-red', mesh: inside }, { ...piece, mesh: outside });
		} else out.push({ ...piece, part, mesh });
	}
	const plus = { label: 'plus', part: 'chrome' };
	out.push({ ...plus, mesh: bar([0.431, 0.99, -2.213], [0.0135, 0.0035, 0.003]) });
	out.push({ ...plus, mesh: bar([0.431, 0.99, -2.213], [0.0035, 0.0135, 0.003]) });
	return out;
}

function bar(center, half) {
	const positions = [];
	const normals = [];
	const indices = [];
	for (const axis of [0, 1, 2])
		for (const side of [1, -1]) {
			const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
			const at = positions.length / 3;
			for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
				const p = [...center];
				p[axis] += side * half[axis];
				p[u] += a * side * half[u];
				p[w] += b * half[w];
				positions.push(...p);
				normals.push(...[0, 1, 2].map((k) => (k === axis ? side : 0)));
			}
			indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
		}
	return {
		positions: Float32Array.from(positions),
		normals: Float32Array.from(normals),
		indices: Uint32Array.from(indices)
	};
}
