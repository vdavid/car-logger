/**
 * The room inside the car as a function: how far a point is from the nearest thing around it, negative inside that
 * thing. Built from `measures.mjs` alone, in true meters, in the model's frame: wheels on y = 0, front toward `+z`, the
 * car's left `+x`, and the boot floor's rear edge at `sillZ`. Seats are the same ones `seats.mjs` draws.
 *
 * Every solid knows which measures it stands on, so its error is known too: `spaceFor` gives the room as it should be
 * (`nominal`), with everything around it as big as the errors allow (`tight`), and as small (`loose`).
 */
import { measures as usual } from './measures.mjs';

export const sillZ = -2.1;
const degrees = Math.PI / 180;

export const rows = {
	'2l': { row: 2, x: 0.435, half: 0.212 },
	'2c': { row: 2, x: 0, half: 0.212 },
	'2r': { row: 2, x: -0.435, half: 0.212 },
	'3l': { row: 3, x: 0.255, half: 0.243 },
	'3r': { row: 3, x: -0.255, half: 0.243 }
};
export const seatNames = Object.keys(rows);
/** Which seats are folded in the named setups. */
export const setups = { seven: [], five: ['3l', '3r'], two: seatNames };

/** How far the second row slides forward from its rearmost place, in meters. The middle one goes 0.165. */
export const slideRange = 0.18;
/** How far the front seats go forward from where `lengthTwo` has them. They slide 0.26 in all; how much of it is left is a guess. */
export const frontRange = 0.15;

/**
 * A seat's side view: `hinge` `[y, z]` of its back, how it leans when upright, its back's size, and how it folds. `move`
 * is how far the back sinks and shifts while it folds, so its rear ends up as the floor.
 */
export function seatShape(row, m = usual) {
	const floor = m.floorHeight.value;
	const second = row === 2;
	const lean = (second ? 16 : 18) * degrees;
	const thick = second ? 0.11 : 0.1;
	const rearAtFloor = sillZ + (second ? m.lengthFive.value : m.lengthSeven.value);
	const hingeY = second ? 0.545 : 0.6;
	// The hinge sits in the middle of the back's thickness, whose rear passes the published place at floor height.
	const hinge = [hingeY, rearAtFloor + (floor - hingeY) * Math.tan(lean) + thick / 2 / Math.cos(lean)];
	const headrest = { height: 0.13, down: 0.05, thick: 0.09 };
	// The folded seat ends at the published length, headrest and all.
	const end = sillZ + (second ? m.lengthFolded.value : m.lengthFive.value - 0.015);
	const rise = second ? m.foldedRise.value : 0;
	const length = second ? 0.57 : 0.45;
	const reach = length + headrest.height - headrest.down;
	const foldAngle = 90 * degrees + lean - (second ? Math.asin(rise / 0.75) : 0);
	const move = [floor + rise / 4 - thick / 2 - hingeY, end - reach - hinge[1]];
	const cushion = second
		? { from: hinge[1] + 0.03, to: hinge[1] + 0.53, top: 0.565, bottom: 0.4, sink: 0.03 }
		: { from: hinge[1] + 0.03, to: hinge[1] + 0.45, top: 0.6, bottom: 0.48, sink: 0.055 };
	return { row, lean, thick, hinge, length, headrest, reach, foldAngle, move, cushion, rise };
}

const lerp = (table, at) => {
	if (at <= table[0][0]) return table[0][1];
	for (let k = 1; k < table.length; k++) {
		const [[a, x], [b, y]] = [table[k - 1], table[k]];
		if (at <= b) return x + ((y - x) * (at - a)) / (b - a);
	}
	return table.at(-1)[1];
};

/** The curves that both the room and the drawn trim follow. */
export function curves(m = usual) {
	const floor = m.floorHeight.value;
	const cabin = m.cabinWidth.value / 2;
	const high = m.highWidth.value / 2;
	const pocket = m.pocketWidth.value / 2;
	const roof = [
		[-1.9, floor + m.heightRear.value - 0.01],
		[-1.5, floor + m.heightFive.value],
		[-1.1, floor + (m.heightFive.value + m.heightMiddle.value) / 2 + 0.01],
		[-0.7, floor + m.foldedRise.value / 2 + m.heightMiddle.value],
		[-0.2, floor + m.heightMiddle.value],
		[0.15, 1.47],
		[0.4, 1.4]
	];
	// Straight up from the sills to the elbows, then in with the windows.
	const wall = [[0.3, cabin - 0.1], [0.5, cabin - 0.06], [0.7, cabin - 0.03], [0.95, cabin], [1.0, cabin - 0.01], [1.1, high + 0.085], [1.2, high + 0.045], [1.3, high], [1.4, high - 0.05], [1.5, high - 0.12]];
	return {
		roof: (z) => lerp(roof, z),
		/** Half the width at a height, further back a little less, with the rear pillars. */
		wall: (y, z) => {
			const side = lerp(wall, y);
			if (z > -1.2) return side;
			const pillars = Math.min(1, (-1.2 - z) / 0.25) * 0.05 * Math.max(0, Math.min(1, (y - 0.9) / 0.1));
			return Math.min(Math.max(side - pillars, y < 0.95 ? pocket : 0), rearTaper(z));
		},
		/** Beside the wheel arches it's this wide: behind them, the floor reaches out to the pockets. */
		arch: { half: m.archWidth.value / 2, top: floor + m.archHeight.value, from: sillZ + 0.375, to: sillZ + m.lengthFive.value - 0.02 },
		/** The closed tailgate's inside. */
		gate: (y) => lerp([[floor + 0.05, sillZ - 0.01], [floor + 0.35, sillZ + 0.03], [floor + m.openingHeight.value, sillZ + m.tailgateLean.value]], y)
	};
	/** Behind the pockets, the walls close in to the tailgate's opening. */
	function rearTaper(z) {
		return lerp([[sillZ, m.openingWidth.value / 2 + 0.01], [sillZ + 0.28, pocket]], z);
	}
}

/** Half the tailgate opening's width at a height over the sill. */
export function openingAt(m = usual) {
	const h = m.openingHeight.value;
	const [low, wide, top] = [m.sillWidth.value / 2, m.openingWidth.value / 2, m.topWidth.value / 2];
	return [[0, low - 0.1], [0.03, low - 0.045], [0.1, low], [0.3, wide], [0.42, wide], [h - 0.1, top], [h - 0.03, top - 0.05], [h, top - 0.11]];
}

/** A box with rounded edges, turned by `angle` in the side view: `[y, z]` along its length is `[cos, sin]`. */
const block = ([x, y, z], [hx, hy, hz], angle = 0, round = 0.01) => {
	const [c, s] = [Math.cos(angle), Math.sin(angle)];
	return (px, py, pz) => {
		const [dy, dz] = [py - y, pz - z];
		const qx = Math.abs(px - x) - hx + round;
		const qy = Math.abs(dy * c + dz * s) - hy + round;
		const qz = Math.abs(dz * c - dy * s) - hz + round;
		return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round;
	};
};
/** Its middle and tilt, for a slab that starts at `[y, z]` and runs `length` at `angle` from straight up, forward. */
const slab = (x, half, [y, z], length, thick, angle, round) =>
	block([x, y + (Math.cos(angle) * length) / 2, z + (Math.sin(angle) * length) / 2], [half, length / 2, thick / 2], angle, round);

/**
 * Everything around the cargo, as `{ name, by, error, at(x, y, z) }`: `at` is the distance to it, `by` the measures it
 * stands on. `seats`: `{ folded: [names], slide, front, passenger: 'normal' | 'reclined', tailgate: 'closed' | 'open' }`.
 */
export function solids({ folded = setups.two, slide = 0, front = 0, passenger = 'normal', tailgate = 'closed' } = {}, m = usual) {
	const list = [];
	const add = (name, by, at, extra = 0) => list.push({ name, by, at, error: Math.hypot(extra, ...by.map((one) => m[one].error)) });
	const floor = m.floorHeight.value;
	const shape = curves(m);
	const inside = tailgate === 'closed' ? () => -Infinity : (y, z) => shape.gate(y) - z - 0.03;
	// With the tailgate up, whatever is behind the opening is outdoors, where no wall or roof is.
	const indoor = (f) => (x, y, z) => Math.max(f(x, y, z), inside(y, z));

	add('roof lining', ['heightMiddle'], indoor((x, y, z) => (z > -0.95 ? shape.roof(z) - 0.12 * x * x - y : 9)));
	add('rear roof lining', ['heightFive'], indoor((x, y, z) => (z <= -0.95 && z > -1.75 ? shape.roof(z) - 0.12 * x * x - y : 9)));
	add('roof lining at the tailgate', ['heightRear'], indoor((x, y, z) => (z <= -1.75 ? shape.roof(z) - 0.12 * x * x - y : 9)));
	// Along a slanted wall the way out is shorter than straight sideways.
	const wall = (x, y, z) => (shape.wall(y, z) - Math.abs(x)) * (y > 1 ? 0.92 : 1);
	add('side windows', ['highWidth'], indoor((x, y, z) => (y > 1.05 ? wall(x, y, z) : 9)));
	add('door trim', ['cabinWidth'], indoor((x, y, z) => (y <= 1.05 && z > -1.2 ? wall(x, y, z) : 9)));
	add('side trim behind the arches', ['pocketWidth'], indoor((x, y, z) => (y <= 1.05 && z <= -1.2 ? wall(x, y, z) : 9)));

	const arch = shape.arch;
	for (const side of [1, -1]) {
		const depth = (arch.to - arch.from) / 2;
		const middle = [side * (arch.half + 0.25), arch.top - 0.3, arch.from + depth];
		add('wheel arch', ['archWidth'], block(middle, [0.25, 0.3 - m.archHeight.error, depth], 0, 0.03));
		add("wheel arch's top", ['archHeight'], block(middle, [0.25 - 0.01, 0.3, depth], 0, 0.03));
	}
	// The boot floor's rear part, with the bumper behind it, and what's under the seats.
	const under = (from, to, top) => block([0, top - 0.5, (from + to) / 2], [0.95, 0.5, (to - from) / 2], 0, 0.004);
	const bootEnd = sillZ + m.lengthSeven.value;
	add('boot floor', [], under(sillZ - 0.21, bootEnd, floor), 0.003);
	add('floor under the third row', [], under(bootEnd - 0.01, sillZ + m.lengthFive.value, 0.45), 0.04);
	add('cabin floor', [], under(sillZ + m.lengthFive.value - 0.01, 1.4, 0.31), 0.03);

	for (const [name, { row, x, half }] of Object.entries(rows)) {
		const s = seatShape(row, m);
		const forward = row === 2 ? Math.min(slide, name === '2c' ? 0.165 : slideRange) : 0;
		const [hy, hz] = [s.hinge[0], s.hinge[1] + forward];
		const label = `${row === 2 ? 'second' : 'third'} row`;
		if (folded.includes(name)) {
			const [y, z] = [hy + s.move[0], hz + s.move[1]];
			const by = row === 2 ? ['foldedRise'] : [];
			const angle = s.foldAngle - s.lean;
			// Lying down, its rear is up. What's below it is no use to anyone.
			const back = slab(x, half + 0.006, [y - 0.02 * Math.cos(angle), z - 0.03], s.reach + 0.03, s.thick, angle, 0.01);
			const below = block([x, y - 0.22, z + s.reach / 2], [half + 0.006, 0.2, s.reach / 2], 0, 0.01);
			add(`folded ${label}`, by, (...p) => Math.min(back(...p), below(...p)), row === 3 ? 0.008 : 0.005);
		} else {
			const by = row === 2 ? ['lengthFive'] : ['lengthSeven'];
			const back = slab(x, half + 0.01, [hy, hz], s.length, s.thick, -s.lean, 0.02);
			const head = slab(x, 0.13, [hy + Math.cos(s.lean) * s.length, hz - Math.sin(s.lean) * s.length], s.headrest.height, s.headrest.thick, -s.lean, 0.03);
			add(`${label}'s back`, by, (...p) => Math.min(back(...p), head(...p)), 0.015);
			// Someone sits there: nothing goes in front of an upright back, nor beside it by the window.
			const inner = x === 0 ? -0.217 : row === 2 ? 0.217 : 0;
			const outer = x === 0 ? 0.217 : 2;
			const lane = x < 0 ? (px) => Math.max(inner + px, -px - outer) : (px) => Math.max(inner - px, px - outer);
			const tan = Math.tan(s.lean);
			const cos = Math.cos(s.lean);
			add(`people in the ${label}`, by, (px, py, pz) => Math.max((hz - (py - hy) * tan - pz) * cos, lane(px)), 0.015);
		}
	}

	// The front: seats, the console between them, the dashboard, and the windscreen.
	const gap = m.seatGap.value / 2;
	const frontRear = sillZ + m.lengthTwo.value + front;
	const lean = 18 * degrees;
	const thick = 0.13;
	const hingeY = 0.45;
	const frontHinge = [hingeY, frontRear + (floor + 0.05 - hingeY) * Math.tan(lean) + thick / 2 / Math.cos(lean)];
	for (const side of [1, -1]) {
		const half = (0.64 - gap) / 2;
		const x = side * (gap + half);
		const who = side > 0 ? 'driver' : 'passenger';
		if (who === 'passenger' && passenger === 'reclined') {
			// Slid forward and leaned back until it rests on the folded seat behind it. The headrest is off.
			const second = seatShape(2, m);
			const rests = folded.includes('2r') ? [floor + second.rise, sillZ + m.lengthFolded.value] : [0.58, -0.4];
			const z = frontHinge[1] - front + frontRange;
			const angle = Math.atan2(rests[1] - z, rests[0] - hingeY);
			// Its underside touches there, so its middle lies half a thickness higher.
			const up = thick / 2 / Math.abs(Math.sin(angle));
			add("reclined passenger seat's back", ['lengthTwo', 'foldedRise'], slab(x, half, [hingeY + up, z], 0.62, thick, angle, 0.04), 0.04);
			add("passenger seat's cushion", [], block([x, 0.45, z + 0.27], [half, 0.13, 0.27], 0, 0.05), 0.04);
			continue;
		}
		add(`${who} seat's back`, ['lengthTwo'], slab(x, half, [hingeY, frontHinge[1]], 0.66, thick, -lean, 0.05), 0.02);
		add(`${who} seat's inner side`, ['seatGap'], slab(x + side * 0.02, half, [hingeY, frontHinge[1]], 0.65, thick - 0.02, -lean, 0.05));
		add(`the ${who}`, ['lengthTwo'], (px, py, pz) => {
			const ahead = (frontHinge[1] - (py - hingeY) * Math.tan(lean) - pz) * Math.cos(lean);
			return Math.max(ahead, side * (side * 0 - px) + gap + (py > 1.05 ? 0.03 : 0));
		});
	}
	add('console', ['consoleHeight'], block([0, m.consoleHeight.value - 0.3, 0.35], [0.12, 0.3, 0.55], 0, 0.03));
	const dash = sillZ + m.dashLength.value;
	add('dashboard', ['dashLength'], block([0, 0.52, dash + 0.5], [0.9, 0.52, 0.5], 0, 0.04));
	const slope = Math.atan2(0.4, 0.9);
	add('windscreen', ['dashLength'], (x, y, z) => (1.39 - y) * Math.cos(slope) - (z - 0.4) * Math.sin(slope) - 0.1 * x * x);

	const outline = openingAt(m);
	const top = floor + m.openingHeight.value;
	if (tailgate === 'closed') add('closed tailgate', ['tailgateLean'], (x, y, z) => (z - shape.gate(y)) * 0.93);
	else {
		/** The frame around the opening: a band along the tailgate's slope with a hole in it. */
		const hole = (x, y) => Math.min(lerp(outline, y - floor) * 1 - Math.abs(x), y - floor + 0.02, top - y);
		const band = (y, z) => Math.abs(z - shape.gate(y) + 0.01) * 0.93 - 0.03;
		add("opening's sides", ['openingWidth', 'sillWidth'], (x, y, z) => (y < top - 0.05 ? Math.max(hole(x, y), band(y, z)) : 9));
		add("opening's top", ['openingHeight', 'topWidth'], (x, y, z) => (y >= top - 0.05 ? Math.max(hole(x, y), band(y, z)) : 9));
	}
	return list;
}

const box = { from: [-0.9, 0.24, -2.6], to: [0.9, 1.62, 1.3] };

/**
 * The room as three grids over the same places, `nominal`, `tight`, and `loose`, read with `room(grid, x, y, z)`.
 * `play` is the least air, in meters, that `tight` keeps around the cargo, for the hands and for whatever isn't quite straight.
 */
export function spaceFor(seats, m = usual, cell = 0.02, play = 0.005) {
	const list = solids(seats, m);
	const size = box.to.map((v, k) => Math.ceil((v - box.from[k]) / cell) + 1);
	const grids = ['nominal', 'tight', 'loose'].map(() => new Float32Array(size[0] * size[1] * size[2]));
	for (let k = 0, n = 0; k < size[2]; k++)
		for (let j = 0; j < size[1]; j++)
			for (let i = 0; i < size[0]; i++, n++) {
				const p = [box.from[0] + i * cell, box.from[1] + j * cell, box.from[2] + k * cell];
				let [a, b, c] = [0.4, 0.4, 0.4];
				for (const { at, error } of list) {
					const d = at(p[0], p[1], p[2]);
					if (d < a) a = d;
					if (d - error < b) b = d - error;
					if (d + error < c) c = d + error;
				}
				[grids[0][n], grids[1][n], grids[2][n]] = [a, b - play, c];
			}
	const [w, h, l] = size;
	const read = (grid) => (x, y, z) => {
		const [u, v, t] = [(x - box.from[0]) / cell, (y - box.from[1]) / cell, (z - box.from[2]) / cell];
		// Behind the car there's nothing in the way. Anywhere else off the grid is inside a wall.
		if (t < 0) return seats?.tailgate === 'open' ? 0.4 : -0.4;
		if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1 || t >= l - 1) return -0.4;
		const [i, j, k] = [u | 0, v | 0, t | 0];
		const [fu, fv, ft] = [u - i, v - j, t - k];
		const n = i + w * (j + h * k);
		const mix = (o) => {
			const near = grid[o] + (grid[o + 1] - grid[o]) * fu;
			return near + (grid[o + w] + (grid[o + w + 1] - grid[o + w]) * fu - near) * fv;
		};
		const near = mix(n);
		return near + (mix(n + w * h) - near) * ft;
	};
	return { list, cell, size, from: box.from, nominal: read(grids[0]), tight: read(grids[1]), loose: read(grids[2]) };
}

/**
 * Liters behind the front seats: `air`, all of it, and `bricks`, what the industry's test bricks of 200 × 100 × 50 mm
 * (one liter each) fill. Both count the box under the boot floor, as Toyota does. `up` ends at the roof or the windows.
 */
export function volumes(seats, m = usual, upTo = Infinity) {
	const cell = 0.025;
	const list = solids({ ...seats, tailgate: 'closed' }, m);
	const from = [-0.8, m.floorHeight.value - 0.4, sillZ - 0.05];
	const front = sillZ + m.lengthTwo.value;
	const [w, h, l] = [64, 50, Math.ceil((front - from[2]) / cell)];
	const free = new Uint8Array(w * h * l);
	let air = 0;
	for (let k = 0; k < l; k++)
		for (let j = 0; j < h; j++)
			for (let i = 0; i < w; i++) {
				const p = [from[0] + (i + 0.5) * cell, from[1] + (j + 0.5) * cell, from[2] + (k + 0.5) * cell];
				if (p[1] > upTo || list.some(({ at }) => at(...p) < 0)) continue;
				air++;
				free[i + w * (j + h * k)] = 1;
			}
	const bricks = [[8, 2, 4], [4, 2, 8], [8, 4, 2], [2, 4, 8], [2, 8, 4], [4, 8, 2]];
	let best = 0;
	// Greedy, from the floor up: each order of the brick's directions gets a try, and what's left over is filled by the others.
	for (let first = 0; first < bricks.length; first++) {
		const left = Uint8Array.from(free);
		let count = 0;
		for (let turn = 0; turn < bricks.length; turn++) {
			const [a, b, c] = bricks[(first + turn) % bricks.length];
			for (let j = 0; j + b <= h; j++)
				for (let k = 0; k + c <= l; k++)
					for (let i = 0; i + a <= w; i++) {
						let fits = true;
						for (let z = k; fits && z < k + c; z++) for (let y = j; fits && y < j + b; y++) for (let x = i; x < i + a; x++) if (!left[x + w * (y + h * z)]) { fits = false; break; }
						if (!fits) continue;
						for (let z = k; z < k + c; z++) for (let y = j; y < j + b; y++) for (let x = i; x < i + a; x++) left[x + w * (y + h * z)] = 0;
						count++;
					}
		}
		best = Math.max(best, count);
	}
	const tray = m.trayVolume.value * 1000;
	return { air: air * cell ** 3 * 1000 + tray, bricks: best + tray };
}
