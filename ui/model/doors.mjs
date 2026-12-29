/**
 * Takes the finished parts (named, in meters, simplified) and moves what opens into `door-fl` … `hood`. The source
 * has a separate sheet for every body panel, so most of this is picking whole sheets by their box. Only the seals,
 * the window frames' shared B-pillar, and the cabin's one-piece lining are cut. Cutting comes after simplifying, so a
 * closed car keeps the surfaces of the car without doors.
 */
import { bounds, clip, concat, splitByPiece, weld } from './geometry.mjs';
import { cutAlong, face, flipped, moved, nearestDepth, openEdges, outline, ring, silhouette, toSegment, walls } from './solid.mjs';

export const openable = ['door-fl', 'door-fr', 'door-rl', 'door-rr', 'tailgate', 'hood'];
const degrees = Math.PI / 180;

/** Half-planes `[nx, ny, nz, d]`, inside where n · p <= d. The seam's groove leans back toward the roof. */
const frontOfSeam = [0, -0.1182, -1, 0.171 - 0.1182 * 1.0955];
const behindSeam = frontOfSeam.map((value) => -value);
/** The seal under the windows rides on the doors, from the small front pane to the rear door's back edge. */
const belt = [[0, 0, 1, 0.79], [0, 0, -1, 1.3], [0, 1, 0, 1.2]];

/** Which part a separate sheet belongs to, by its box; null stays on the car. */
export function ownerOf(part, { min, max }) {
	const x = (min[0] + max[0]) / 2;
	const side = x > 0 ? 'l' : 'r';
	if (Math.abs(x) > 0.5 && max[1] > 0.6 && min[1] > 0.2) {
		if (min[2] > -0.25 && max[2] < 1) return `door-f${side}`;
		if (min[2] > -1.4 && max[2] < -0.1) return `door-r${side}`;
	}
	// The rear lamps, all of them, sit on the body beside the tailgate.
	if (max[2] < -1.8 && min[1] > 0.6 && Math.abs(x) < 0.62) return 'tailgate';
	if (part === 'body' && min[2] > 1.2 && min[1] > 0.8 && Math.abs(x) < 0.1) return 'hood';
	return null;
}

const carved = ['body', 'glass-front', 'glass-rear', 'trim', 'chrome', 'badge', 'lens', 'lens-red', 'lights-rear'];
const childName = (part, node) => `${part === 'glass-front' ? 'glass' : part}-${node}`;

/**
 * Takes a Map of part name to mesh; gives `fixed` (what stays, same names, plus `opening-<node>`) and `open`:
 * `{ name, origin, hinge, openAngle, meshes: Map }`, with meshes still in the car's own space.
 */
export function doors(parts) {
	const fixed = new Map(parts);
	const taken = new Map(openable.map((name) => [name, new Map()]));
	const give = (node, name, mesh) => {
		if (!mesh.indices.length) return;
		const own = taken.get(node);
		own.set(name, own.has(name) ? concat([own.get(name), mesh]) : mesh);
	};
	for (const part of carved) {
		if (!parts.has(part)) continue;
		const mesh = parts.get(part);
		const stays = [];
		for (const [key, sheet] of splitByPiece(mesh, (_, id) => id)) {
			const whole = weld(sheet);
			const box = bounds([whole]);
			const owner = ownerOf(part, box);
			if (owner) give(owner, childName(part, owner), whole);
			else if (part === 'trim' && isWindowFrame(box)) {
				const side = box.min[0] > 0 ? 'l' : 'r';
				const { inside, outside } = clip(whole, [frontOfSeam]);
				give(`door-f${side}`, `trim-door-f${side}`, weld(inside));
				give(`door-r${side}`, `trim-door-r${side}`, weld(outside));
			} else if (part === 'trim' && isWindowSeal(box)) {
				const side = box.min[0] > 0 ? 'l' : 'r';
				const { inside, outside } = clip(whole, belt);
				stays.push(weld(outside));
				const halves = clip(weld(inside), [frontOfSeam]);
				give(`door-f${side}`, `trim-door-f${side}`, weld(halves.inside));
				give(`door-r${side}`, `trim-door-r${side}`, weld(halves.outside));
			} else stays.push(whole);
		}
		if (stays.length) fixed.set(part, weld(concat(stays)));
		else fixed.delete(part);
	}
	const get = (node, ...names) => names.map((name) => taken.get(node).get(childName(name, node))).filter(Boolean);
	const open = [];
	for (const end of ['f', 'r'])
		for (const side of ['l', 'r']) {
			const node = `door-${end}${side}`;
			const [skin] = get(node, 'body');
			const all = get(node, 'body', 'trim', end === 'f' ? 'glass-front' : 'glass-rear');
			const { inner, card, opening, rest } = insideDoor(node, side === 'l' ? 1 : -1, all, get(node, 'body', 'trim'), fixed.get('interior'));
			give(node, `inner-${node}`, inner);
			give(node, `interior-${node}`, card);
			fixed.set('interior', rest);
			fixed.set(`opening-${node}`, opening);
			open.push({ name: node, ...doorHinge(panelOf(skin), side === 'l' ? 1 : -1) });
		}
	const gate = get('tailgate', 'body', 'trim');
	// The lining's thin ledge under the rear window goes: hidden while closed, it would hang across the open boot.
	const ledge = clip(fixed.get('interior'), [[0, 0, 1, -2], [1, 0, 0, 0.56], [-1, 0, 0, 0.56], [0, -1, 0, -0.8], [0, 1, 0, 1.3]]);
	fixed.set('interior', weld(ledge.outside));
	const behind = insideTailgate([...gate, ...get('tailgate', 'glass-rear')], ...gate);
	give('tailgate', 'inner-tailgate', behind.inner);
	fixed.set('opening-tailgate', behind.opening);
	const gateBox = bounds(get('tailgate', 'body'));
	open.push({ name: 'tailgate', origin: [0, gateBox.max[1], gateBox.max[2]], hinge: [1, 0, 0], openAngle: 78 * degrees });

	// The walls and the roof are their own part, so the app can take them off and leave the seats.
	const cabin = [...splitByPiece(fixed.get('interior'), (_, id) => id).values()].map(weld);
	const { lining = [], interior = [] } = Object.groupBy(cabin, (sheet) => (isLining(bounds([sheet])) ? 'lining' : 'interior'));
	for (const [name, sheets] of [['lining', lining], ['interior', interior]])
		if (sheets.length) fixed.set(name, concat(sheets));
		else fixed.delete(name);

	const [lid] = get('hood', 'body');
	const under = insideHood(lid);
	give('hood', 'inner-hood', under.inner);
	fixed.set('opening-hood', under.opening);
	const lidBox = bounds([lid]);
	open.push({ name: 'hood', origin: [0, lidBox.max[1] - 0.02, lidBox.min[2] + 0.01], hinge: [-1, 0, 0], openAngle: 48 * degrees });
	return { fixed, open: open.map((part) => ({ ...part, meshes: taken.get(part.name) })) };
}

/** Reaches the roof or a wall. The headrests end below, and the dashboard is wide but ahead. */
const isLining = ({ min, max }) => max[1] > 1.42 || (Math.max(-min[0], max[0]) > 0.66 && min[2] < -0.1);
/** The black frames of both windows of one side, one sheet from the front pane to the rear one. */
const isWindowFrame = ({ min, max }) => min[2] < -1.2 && min[2] > -1.4 && max[2] > 0.7 && max[2] < 0.9 && min[1] > 0.9 && min[0] * max[0] > 0;
/** The thin seal around all of one side's windows. */
const isWindowSeal = ({ min, max }) => min[2] < -1.6 && max[2] > 1.1 && min[1] > 0.9 && min[0] * max[0] > 0;

/** A door's skin without its mirror and handle: its biggest sheet. */
export function panelOf(mesh) {
	return [...splitByPiece(mesh, (_, id) => id).values()].map(weld).sort((a, b) => boxSize(b) - boxSize(a))[0];
}
const boxSize = (mesh) => {
	const { min, max } = bounds([mesh]);
	return (max[1] - min[1]) * (max[2] - min[2]);
};

/**
 * Upright, along the panel's front edge and as far out as it gets there: then the edge swings into the door's own
 * place, never into the panel in front. `side` is 1 on the car's left (+x).
 */
export function doorHinge(panel, side) {
	const { min, max } = bounds([panel]);
	let out = 0;
	for (let v = 0; v < panel.positions.length; v += 3) if (panel.positions[v + 2] > max[2] - 0.03) out = Math.max(out, panel.positions[v] * side);
	return { origin: [out * side, (min[1] + max[1]) / 2, max[2]], hinge: [0, -side, 0], openAngle: 65 * degrees };
}

function insideDoor(node, side, all, solid, cabin) {
	const view = { u: 2, v: 1, depth: 0, sign: side };
	const skin = silhouette(all, view);
	const edge = outline(skin);
	const cardEdge = outline(skin, { inset: 0.035, tolerance: 0.008 });
	const wide = outline(skin, { inset: -0.004, tolerance: 0.006 });
	const sheets = [...splitByPiece(cabin, (_, id) => id).values()].map(weld).sort((a, b) => boxSize(b) - boxSize(a));
	// Only its wall on this side, down to where it curves into the floor and up to where it curves into the roof.
	const wall = clip(sheets[0], [[-side, -0.15, 0, -0.7]]);
	const shell = weld(wall.inside);
	const shellDepth = silhouette([shell], view, 0.004);
	const skinAt = ([, y, z]) => nearestDepth(skin, z, y);
	const shellAt = (y, z) => nearestDepth(shellDepth, z, y);

	const card = cutAlong(shell, cardEdge, view);
	const around = cutAlong(card.outside, wide, view);
	const onSeam = ([a, b]) => {
		const middle = [(a[2] + b[2]) / 2, (a[1] + b[1]) / 2];
		return [...card.seams, ...around.seams].some(([p, q]) => toSegment(middle, p, q) < 2e-4);
	};
	const rim = walls(
		openEdges(card.inside).filter((e) => !onSeam(e)),
		(p) => [side * Math.max(Math.abs(p[0]), skinAt(p) - 0.008), p[1], p[2]]
	);
	const backs = solid.map((mesh) => thick(mesh, view, (p) => {
		const x = Math.abs(p[0]);
		return side * Math.min(x - 0.004, Math.max(x - 0.03, (shellAt(p[1], p[2]) ?? 0) + 0.004));
	}));
	// From just behind the skin's edge to the lining; below the lining's floor, up a sill to it.
	const floor = 0.37;
	const jamb = walls(
		ring(edge, view, ([z, y]) => [side * (nearestDepth(skin, z, y) - 0.002), y, z]),
		([x, y, z]) => {
			const up = Math.max(y, floor);
			return [side * Math.min(Math.abs(x) - 0.01, shellAt(up, z) ?? 0.6), up, z];
		}
	);
	// Under the lining's floor, which has holes at the sills' ends.
	const low = edge.filter(([, y]) => y < 0.45).map(([z]) => z);
	const [back, front] = [Math.min(...low), Math.max(...low)];
	const plate = (x0, x1, z0, z1) => face([[x0 * side, z0], [x1 * side, z0], [x1 * side, z1], [x0 * side, z1]], { u: 0, v: 2, depth: 1, sign: 1 }, () => 0.285);
	// Beside the wheel it stays inside of the tire.
	const underfloor = concat([plate(0.05, 0.78, back, front), plate(0.05, 0.6, back - 0.3, back)]);
	return {
		inner: concat([...backs, rim]),
		card: card.inside,
		opening: concat([jamb, underfloor, flipped(around.inside)]),
		rest: concat([weld(wall.outside), around.inside, around.outside, ...sheets.slice(1)])
	};
}

let looser = (mesh) => mesh;
/** The builder hands in its simplifier, for the backs of panels, which nobody sees up close. */
export const setLooser = (f) => (looser = f);

/** The back and the edges of a sheet, which itself stays as it is. `to` gives the back's depth. */
function thick(mesh, view, to) {
	const rough = looser(mesh);
	const back = (p) => p.map((value, k) => (k === view.depth ? to(p) : value));
	return concat([flipped(moved(rough, back)), walls(openEdges(rough), back)]);
}

function insideTailgate(all, body, windowFrame) {
	const view = { u: 0, v: 1, depth: 2, sign: -1 };
	const skin = silhouette(all, view);
	const edge = outline(skin);
	// The window's black border stays thin, or it would show through the glass.
	const inner = concat([thick(body, view, (p) => p[2] + 0.03), thick(windowFrame, view, (p) => p[2] + 0.008)]);
	const opening = walls(
		// Below, it reaches across the gap to the bumper.
		ring(edge, view, ([x, y]) => [x, y < 0.75 ? y - 0.012 : y, -(nearestDepth(skin, x, y) - 0.014)]),
		// The boot's own floor and trim start right behind the sill, so down there it stays short.
		([x, y, z]) => [x * 0.92, y < 0.8 ? 0.7 : y - 0.02, z + 0.07 + Math.max(0, Math.min(1, (y - 0.85) / 0.15)) * 0.13]
	);
	return { inner, opening };
}

function insideHood(lid) {
	const view = { u: 0, v: 2, depth: 1, sign: 1 };
	const skin = silhouette([lid], view);
	const edge = outline(skin);
	// Deep enough for the engine, and just inside of the front wheels.
	const bottom = 0.23;
	const inward = ([x, z]) => [Math.max(-0.61, Math.min(0.61, x * 0.98)), 1.72 + (z - 1.72) * 0.97];
	const inner = thick(lid, view, (p) => p[1] - 0.025);
	const tub = walls(
		ring(edge, view, ([x, z]) => [x, nearestDepth(skin, x, z) - 0.002, z]),
		([x, , z]) => [inward([x, z])[0], bottom, inward([x, z])[1]]
	);
	return { inner, opening: concat([tub, face(edge.map(inward), view, () => bottom)]) };
}
