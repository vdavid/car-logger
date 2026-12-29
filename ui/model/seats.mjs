/**
 * The second and third row, seat by seat, and the boot around them. The source car has one bench that can't fold and no
 * third row. Everything here follows `space.mjs`, so what's drawn is what `fits.mjs` reckons with.
 */
import { clip, concat, smoothNormals, splitByPiece, weld } from './geometry.mjs';
import { triangles } from './solid.mjs';
import { measures } from './measures.mjs';
import { curves, rows, seatShape, sillZ, slideRange } from './space.mjs';

const power = (v, e) => Math.sign(v) * Math.abs(v) ** e;

/**
 * A cushion: rings stacked along `u` from 0 to `length`, each a rounded box of half `wide` by half `thick`. `soft` pulls
 * its middle in on the front, between the bolsters. The rear is plain, since cargo lies on it. `at(across, along, out)`
 * puts a point into the car, `out` toward the front of the cushion.
 */
function cushion({ wide, thick, length, soft, crown = 0, round = 0.035 }, at, around = 26) {
	const stations = [];
	// The ends curve in, in a few steps.
	for (const a of [0, 0.35, 0.7, 1]) stations.push([round * (1 - Math.cos((a * Math.PI) / 2)), 1 - Math.sin((a * Math.PI) / 2)]);
	const steps = 5;
	const along = [...stations.map(([u, inset]) => [u, inset]), ...Array.from({ length: steps - 1 }, (_, k) => [round + ((length - 2 * round) * (k + 1)) / steps, 0]), ...stations.toReversed().map(([u, inset]) => [length - u, inset])];
	const positions = [];
	const indices = [];
	for (const [u, inset] of along) {
		const pull = inset * round;
		const middle = Math.sin((Math.PI * u) / length);
		for (let k = 0; k < around; k++) {
			const angle = (2 * Math.PI * k) / around;
			const x = power(Math.cos(angle), 0.34) * (wide - pull);
			const y = power(Math.sin(angle), 0.4) * (thick - pull);
			const front = Math.max(0, Math.sin(angle)) ** 0.4;
			const dent = soft * front * middle ** 0.5 * Math.max(0, 1 - (x / (wide * 0.72)) ** 4) - crown * front * middle;
			positions.push(...at(x, u, y - dent));
		}
	}
	const ring = (n, k) => n * around + (k % around);
	for (let n = 0; n < along.length - 1; n++) for (let k = 0; k < around; k++) indices.push(ring(n, k), ring(n, k + 1), ring(n + 1, k + 1), ring(n, k), ring(n + 1, k + 1), ring(n + 1, k));
	for (const [n, flip] of [[0, true], [along.length - 1, false]]) for (let k = 1; k < around - 1; k++) indices.push(ring(n, 0), ring(n, flip ? k + 1 : k), ring(n, flip ? k : k + 1));
	const mesh = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
	return outward({ ...mesh, normals: smoothNormals(mesh.positions, mesh.indices) });
}

/** Turns a closed mesh the right way round, whichever way it was put into the car. */
function outward(mesh) {
	let volume = 0;
	const p = mesh.positions;
	for (let t = 0; t < mesh.indices.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => mesh.indices[t + k] * 3);
		volume += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
	}
	if (volume > 0) return mesh;
	const indices = mesh.indices.slice();
	for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
	return { ...mesh, indices, normals: mesh.normals.map((n) => -n) };
}

/** One row's meshes around their own origins: `base` around the seat's, `back` and `headrest` around the hinge. */
function rowMeshes(row) {
	const s = seatShape(row);
	const half = row === 2 ? rows['2l'].half : rows['3l'].half;
	const [sin, cos] = [Math.sin(s.lean), Math.cos(s.lean)];
	// Up along the leaning back, and out of its front.
	const onBack = (up) => (x, u, out) => [x, (u + up) * cos + out * sin, -(u + up) * sin + out * cos];
	const { from, to, top, bottom } = s.cushion;
	const long = to - from;
	const base = cushion({ wide: half, thick: (top - bottom) / 2, length: long, soft: 0.018, crown: -0.004 }, (x, u, out) => [x, (top + bottom) / 2 + out + 0.02 * (u / long), from + u - s.hinge[1]]);
	const feet = row === 2 ? boxMesh([half * 0.86, (bottom + 0.02 - 0.31) / 2, long * 0.34], [0, (bottom + 0.02 + 0.31) / 2, from + long * 0.42 - s.hinge[1]]) : null;
	return {
		shape: s,
		base: feet ? concat([base, feet]) : base,
		back: cushion({ wide: half, thick: s.thick / 2, length: s.length + 0.05, soft: 0.02 }, onBack(-0.05)),
		headrest: cushion({ wide: 0.13, thick: s.headrest.thick / 2, length: s.headrest.height, soft: 0, crown: 0.01, round: 0.03 }, onBack(s.length + 0.004), 18)
	};
}

function boxMesh([hx, hy, hz], [x, y, z]) {
	const positions = [];
	const indices = [];
	for (const [u, v, w] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]])
		for (const side of [1, -1]) {
			const at = positions.length / 3;
			for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
				const p = [0, 0, 0];
				[p[u], p[v], p[w]] = [a * side, b, side];
				positions.push(p[0] * hx + x, p[1] * hy + y, p[2] * hz + z);
			}
			indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
		}
	return triangles(positions, indices);
}

/**
 * `{ name, origin, extras, base, back: { name, origin, extras, mesh }, headrest: … }` per seat, with meshes around their
 * node's origin and shared between seats of a row. Folding by `t`: turn the back around `hinge` by `openAngle * t`,
 * shift it by `move * t`, and shift the base and the headrest by their own `move * t`.
 */
export function seats() {
	const made = { 2: rowMeshes(2), 3: rowMeshes(3) };
	return Object.entries(rows).map(([name, { row, x }]) => {
		const { shape: s, base, back, headrest } = made[row];
		const slide = row === 2 ? { slide: name === '2c' ? 0.165 : slideRange } : {};
		return {
			name: `seat-${name}`,
			row,
			origin: [x, 0, s.hinge[1]],
			extras: slide,
			base: { name: `interior-seat-${name}`, extras: { move: [0, -s.cushion.sink, 0] }, mesh: base },
			back: { name: `back-${name}`, child: `interior-back-${name}`, origin: [0, s.hinge[0], 0], extras: { hinge: [1, 0, 0], openAngle: s.foldAngle, move: [0, ...s.move] }, mesh: back },
			headrest: { name: `interior-headrest-${name}`, extras: { move: [0, -s.headrest.down * Math.cos(s.lean), s.headrest.down * Math.sin(s.lean)] }, mesh: headrest }
		};
	});
}

/** The source's bench and its headrests go: they'd stand in the new seats. */
export const isBench = ({ min, max }) => max[2] < -0.4 && min[2] > -1.3 && min[1] > 0.4 && max[1] < 1.42 && Math.max(-min[0], max[0]) < 0.65 && max[1] - min[1] > 0.1;
export function withoutBench(mesh) {
	const kept = [];
	let gone = 0;
	for (const sheet of splitByPiece(mesh, (_, id) => id).values()) {
		const one = weld(sheet);
		const { min, max } = boxOf(one);
		if (isBench({ min, max })) gone++;
		else kept.push(one);
	}
	if (gone !== 3) throw new Error(`The rear bench and its two headrests should go, but ${gone} pieces match`);
	return concat(kept);
}
const boxOf = ({ positions: p }) => {
	const [min, max] = [[9, 9, 9], [-9, -9, -9]];
	for (let v = 0; v < p.length; v++) {
		min[v % 3] = Math.min(min[v % 3], p[v]);
		max[v % 3] = Math.max(max[v % 3], p[v]);
	}
	return { min, max };
};

/** Up to where the new boot replaces the source's soft tub: its walls, its rising floor, and its loose ends by the tailgate. */
const boot = { front: -1.3, floor: -1.04, top: 1.06 };
export function withoutTub(lining) {
	const tub = [
		[[0, 0, 1, boot.front], [0, 1, 0, boot.top]],
		[[0, 0, 1, boot.floor], [0, 1, 0, 1], [1, 0, 0, 0.63], [-1, 0, 0, 0.63]],
		[[0, 0, 1, -1.96], [0, 1, 0, 1.25]]
	];
	return tub.reduce((left, box) => weld(clip(left, box).outside), lining);
}

/** A smooth sheet through rows of points, facing whichever side `toward` is on. */
function sheet(lines, toward) {
	const wide = lines[0].length;
	const positions = lines.flat(2);
	const indices = [];
	for (let j = 0; j < lines.length - 1; j++)
		for (let i = 0; i < wide - 1; i++) {
			const at = j * wide + i;
			indices.push(at, at + 1, at + wide + 1, at, at + wide + 1, at + wide);
		}
	const mesh = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
	const normals = smoothNormals(mesh.positions, mesh.indices);
	let facing = 0;
	for (let v = 0; v < positions.length; v += 3) facing += [0, 1, 2].reduce((sum, k) => sum + normals[v + k] * (toward[k] - positions[v + k]), 0);
	if (facing < 0) {
		for (let t = 0; t < indices.length; t += 3) [mesh.indices[t + 1], mesh.indices[t + 2]] = [mesh.indices[t + 2], mesh.indices[t + 1]];
		normals.forEach((n, k) => (normals[k] = -n));
	}
	return { ...mesh, normals };
}

/** The boot: its floor with the lid over the box below, the sill, the wheel arches, and the trim up to the windows. */
export function bootTrim() {
	const { wall, arch } = curves();
	const floor = measures.floorHeight.value;
	const rear = sillZ + measures.lengthSeven.value;
	const front = sillZ + measures.lengthFive.value;
	const smooth = (a, b, v) => {
		const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};
	// Where the floor meets the side: the arch, and behind it out into the pocket. The corner is rounded.
	const foot = (z) => arch.half + (wall(floor, z) - arch.half) * (1 - smooth(arch.from - 0.05, arch.from + 0.03, z));
	// Toward the doors the source's lining is narrower than the real one, so the trim runs into it.
	const side = (y, z) => {
		const own = wall(y, z);
		return own + (Math.min(own, 0.66) - own) * smooth(-1.55, boot.front, z);
	};
	const half = 0.655;
	const arches = [-1.2, arch.to];
	// The source's pillars, where they're cut off.
	const pillar = (z) => 0.592 + 0.053 * smooth(-1.85, -1.4, z);
	const zs = [sillZ, -2.05, -2.0, -1.95, -1.9, -1.84, -1.8, -1.775, -1.75, -1.725, -1.7, -1.6, -1.5, -1.4, boot.front];
	const parts = [];
	const inside = [0, floor + 0.5, -1.7];
	for (const s of [1, -1]) {
		const line = (f, more = []) => [...zs, ...more].map((z) => f(z).map(([x, y]) => [x * s, y, z]));
		const [low, top] = [arch.top - 0.03, arch.top];
		parts.push(
			sheet(line((z) => [[foot(z), floor - 0.02], [foot(z), low - 0.02], [foot(z) + 0.004, low], [foot(z) + 0.012, low + 0.018], [foot(z) + 0.03, top]], arches), inside),
			sheet(line((z) => [[foot(z) + 0.03, top], [Math.max(foot(z) + 0.031, z > boot.front ? half : side(top, z)), top + 0.002]], arches), [0, 3, -1.7]),
			sheet(line((z) => [0, 0.25, 0.5, 0.75, 1].map((t) => [Math.max(side(top + (boot.top - top) * t, z), 0.5), top + (boot.top - top) * t])), inside),
			// The ledge under the windows, back in to the source's pillars.
			sheet(zs.filter((z) => z > -1.98).map((z) => [[side(boot.top, z) * s, boot.top, z], [Math.min(side(boot.top, z), pillar(z)) * s, boot.top + 0.004, z]]), [0, 3, -1.7]),
			// The arch's front end, behind the second row.
			sheet([floor - 0.3, arch.top].map((y) => [[arch.half * s, y, arch.to], [half * s, y, arch.to]]), [0, floor, 2])
		);
	}
	const across = (z, half) => [-1, -0.5, 0, 0.5, 1].map((t) => [t * half, floor + 0.003, z]);
	const up = [0, 5, -1.9];
	// The lid over the box is a little higher than the strips beside it, so its edge shows.
	const lid = { half: 0.46, from: sillZ + 0.03, to: rear - 0.004 };
	parts.push(sheet([across(lid.from, lid.half), across(lid.to, lid.half)], up));
	for (const s of [1, -1]) parts.push(sheet(zs.filter((z) => z <= rear + 0.01).map((z) => [[(lid.half - 0.004) * s, floor, z], [(foot(z) + 0.004) * s, floor, z]]), up));
	// Under the seats, where it only shows in the gaps.
	const step = (points, toward, wide = arch.half) => sheet(points.map(([z, y]) => [[-wide, y, z], [wide, y, z]]), toward);
	parts.push(step([[rear - 0.004, floor], [rear - 0.004, 0.46]], [0, 0.6, 0]), step([[rear - 0.004, 0.46], [arch.to, 0.46]], up), step([[arch.to, 0.46], [boot.floor, 0.42]], up, half), step([[boot.floor, 0.42], [boot.floor, 0.3]], [0, 0.4, 0], half));
	// The sill's plate, a little higher than the floor, down to the seal.
	const plateHalf = measures.sillWidth.value / 2 + 0.03;
	const plate = [[sillZ + 0.03, floor], [sillZ + 0.02, floor + 0.01], [sillZ - 0.05, floor + 0.01], [sillZ - 0.075, floor - 0.02]];
	const sill = sheet(plate.map(([z, y]) => [[-plateHalf, y, z], [0, y, z], [plateHalf, y, z]]), up);
	return { boot: weld(concat(parts)), sill: weld(sill) };
}
