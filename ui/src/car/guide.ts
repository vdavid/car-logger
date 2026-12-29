/**
 * What a maintenance guide does to the painted car: it lights up parts, takes some off, makes some see-through, puts the car on
 * stands, and moves a part the way it goes, with a small arrow. All of it is in the 3D model by name. A name that isn't there
 * leaves the car as it is, seen from the step's side.
 */
import {
	Box3,
	ConeGeometry,
	CylinderGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	TorusGeometry,
	Vector3,
	type Material,
	type Object3D,
	type PerspectiveCamera
} from 'three';
import type { PartName } from '../guides/parts';
import type { Way } from '../guides/types';
import type { Picture, Turn } from '../logic/guide';
import { sideView, type View } from './camera';
import { about, alike, nodeOf } from './guideParts';
import { glass } from './hybrid';
import type { Anchor } from './labels';

/** As `--point` in `app.css`. It means “this one”, and nothing else in the app has it. */
const pointColor = '#c3adff';
/** As `--warn`. */
const wrongColor = '#ff8a70';
/** After everything else on the painted car. */
const order = { ghost: 5, glow: 20, arrow: 24 };
/** How high a raised end stands, as the model's jacks and stands need it. */
const lifted = 0.25;
const axles = { front: 1.42, rear: -1.46 };
const strokeMs = 1700;
const strokes = 2;

const fixedWays: Partial<Record<Way, readonly [number, number, number]>> = {
	up: [0, 1, 0],
	down: [0, -1, 0],
	forward: [0, 0, 1],
	back: [0, 0, -1],
	left: [1, 0, 0],
	right: [-1, 0, 0]
};
const [up, toViewer] = [new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

interface Part {
	name: PartName;
	node: Object3D;
	meshes: Mesh[];
	center: Vector3;
	radius: number;
	/** Half its size each way. */
	half: Vector3;
	/** The way it comes off, and how far. */
	out?: Vector3;
}

export interface GuideLayer {
	/** `null` puts everything back. Returns where to look from. */
	set(picture: Picture | null, wide: boolean): View | undefined;
	/** Whether one of the model's `workshop-…` groups is in the picture. */
	needs(group: string): boolean;
	/** How high each end of the car should stand. */
	readonly raise: { front: number; rear: number };
	/** Puts the car there. */
	stand(front: number, rear: number): void;
	/** Moves the part and its arrow, for a few strokes and then no more. True while it does. */
	step(elapsedMs: number, still: boolean): boolean;
	/** The names of the lit parts, and the words that belong on them. */
	anchors(camera: PerspectiveCamera, width: number, height: number): Anchor[];
	/** Something in the picture is only about there. */
	readonly approximate: boolean;
	dispose(): void;
}

/** `car` holds everything that goes up with it. */
export function createGuide(car: Object3D): GuideLayer {
	const glow = glass(pointColor, 0.4, 0.6, 1.6);
	/** What other parts hide shines through them a little. */
	const through = glass(pointColor, 0.05, 0.25, 1.8);
	through.depthTest = false;
	const wrong = glass(wrongColor, 0.4, 0.5, 1.6);
	const flat = { transparent: true, toneMapped: false };
	/** For lamps, whose patches are flat. */
	const flatGlow = new MeshBasicMaterial({
		color: pointColor,
		opacity: 0.8,
		depthWrite: false,
		...flat
	});
	const ghost = glass('#a9b8c4', 0.05, 0.5, 2);
	const arrowPaint = new MeshBasicMaterial({ color: '#ffffff', depthTest: false, ...flat });
	const shaft = new CylinderGeometry(0.06, 0.06, 0.66, 14).translate(0, 0.33, 0);
	const tip = new ConeGeometry(0.17, 0.36, 22).translate(0, 0.82, 0);
	const sweep = Math.PI * 1.35;
	const bow = new TorusGeometry(1, 0.06, 10, 48, sweep);
	const bowTip = new ConeGeometry(0.19, 0.42, 22);
	const owned: { dispose(): void }[] = [glow, through, wrong, flatGlow, ghost, arrowPaint];
	owned.push(shaft, tip, bow, bowTip);

	const find = (name: string) => car.getObjectByName(name);
	addValves(find);
	const groups = new Map<string, Object3D>();
	const tools: Object3D[] = [];
	const notForLifting: Object3D[] = [];
	car.traverse((node) => {
		const { workshop, raised, notForLifting: never } = node.userData;
		if (workshop) groups.set(node.name, node);
		if (raised) tools.push(node);
		if (never) notForLifting.push(node);
	});
	/** Without the dark backs of doors, the seams, and the nameless light around lamps. The hood's back is what an open one shows. */
	const meshesIn = (node: Object3D) => {
		const meshes: Mesh[] = [];
		node.traverse((it) => {
			if (it instanceof Mesh && it.name && !/^(inner-(?!hood)|opening|edge)/.test(it.name))
				meshes.push(it);
		});
		return meshes;
	};
	const groupOf = (node: Object3D | null) => {
		for (let it = node; it; it = it.parent) if (it.userData.workshop) return it.name;
	};

	/** How to put everything back, in the order it was done. */
	let undo: (() => void)[] = [];
	const needed = new Set<string>();
	const raise = { front: 0, rear: 0 };
	let named: { text: string; on: Object3D; at: Vector3; kind?: Anchor['kind'] }[] = [];
	let approximate = false;
	const arrow = new Group();
	car.add(arrow);
	/** From 0, where it's fitted or nearly so, to 1, where it rests. */
	let push: ((share: number) => void) | undefined;
	let played = 0;
	const share = () => 0.5 + 0.5 * Math.cos((played / strokeMs) * 2 * Math.PI);

	const add = (thing: Object3D, to: Object3D, drawn: number) => {
		thing.renderOrder = drawn;
		to.add(thing);
		undo.push(() => thing.removeFromParent());
	};
	const show = (node: Object3D, visible: boolean) => {
		const before = node.visible;
		node.visible = visible;
		undo.push(() => (node.visible = before));
	};
	function light(meshes: Mesh[], paints: Material[]) {
		for (const mesh of meshes) {
			// The other season's wheels are in the model too. A lamp's patch is hidden while it's off, and the hood's back while it's shut.
			const lamp = mesh.name.startsWith('lamp-');
			const inner = mesh.name.startsWith('inner-');
			if (!mesh.visible && !lamp && !inner) continue;
			for (const paint of lamp ? [flatGlow] : inner ? paints.slice(0, 1) : paints) {
				const shine = new Mesh(mesh.geometry, paint);
				shine.position.copy(mesh.position);
				shine.quaternion.copy(mesh.quaternion);
				shine.scale.copy(mesh.scale);
				add(shine, mesh.parent!, order.glow);
			}
		}
	}

	function drawArrow(part: Part, way: Way, span: number) {
		const out = part.out?.clone().normalize() ?? up;
		const pointer = new Group();
		arrow.position.copy(part.center);
		if (way === 'loosen' || way === 'tighten') {
			// Counterclockwise loosens, seen from the head.
			const spin = way === 'loosen' ? 1 : -1;
			const end = spin > 0 ? sweep : 0;
			const head = new Mesh(bowTip, arrowPaint);
			head.position.set(Math.cos(end), Math.sin(end), 0);
			head.rotation.z = end + (spin > 0 ? 0 : Math.PI);
			pointer.add(new Mesh(bow, arrowPaint), head);
			pointer.scale.setScalar(Math.min(span * 0.2, Math.max(part.radius * 1.3, span * 0.12)));
			arrow.quaternion.setFromUnitVectors(toViewer, axisOf(part, true));
			push = (share) => (pointer.rotation.z = spin * (share - 0.5) * 0.9);
		} else {
			const fixed = fixedWays[way];
			const toward = fixed ? new Vector3(...fixed) : way === 'in' ? out.clone().negate() : out;
			const length = span * 0.17;
			const { x, y, z } = part.half;
			const deep = Math.abs(toward.x) * x + Math.abs(toward.y) * y + Math.abs(toward.z) * z;
			const gap = Math.min(deep, span * 0.25) + length * 0.3;
			// Going on, it comes from outside and ends at the part. Coming off, it starts there.
			const start = toward.dot(out) < 0 ? -gap - length : gap;
			pointer.add(new Mesh(shaft, arrowPaint), new Mesh(tip, arrowPaint));
			pointer.scale.setScalar(length);
			pointer.position.y = start;
			arrow.quaternion.setFromUnitVectors(up, toward);
			const { node } = part;
			const from = node.position.clone();
			const [away, moved] = [part.out ?? new Vector3(), arrow.position.clone()];
			// It rests off its place: there's room to see both, and which way it goes.
			push = (share) => {
				const now = 0.45 + 0.55 * share;
				node.position.copy(from).addScaledVector(away, now);
				arrow.position.copy(moved).addScaledVector(away, now);
				if (!part.out) pointer.position.y = start + length * 0.4 * (share - 1);
			};
			undo.push(() => node.position.copy(from));
		}
		for (const piece of pointer.children) piece.renderOrder = order.arrow;
		add(pointer, arrow, order.arrow);
	}

	function clear() {
		for (const back of undo.reverse()) back();
		undo = [];
		named = [];
		needed.clear();
		push = undefined;
		approximate = false;
		raise.front = raise.rear = 0;
	}

	const box = new Box3();
	const size = new Vector3();
	function build(picture: Picture, wide: boolean): View {
		const { view } = picture;
		const turn = turnAt(picture);
		const parts = new Map<PartName, Part | undefined>();
		/** Only while the car stands flat, and nothing has moved yet: then its own space is the scene's. */
		const part = (name: PartName): Part | undefined => {
			if (parts.has(name)) return parts.get(name);
			const node = find(nodeOf(name, turn));
			let found: Part | undefined;
			if (node) {
				const meshes = meshesIn(node);
				const { also } = about[name];
				if (also) car.traverse((it) => it instanceof Mesh && also.test(it.name) && meshes.push(it));
				box.makeEmpty();
				for (const mesh of meshes)
					if (mesh.visible || meshes.length === 1) box.expandByObject(mesh);
				if (box.isEmpty()) for (const mesh of meshes) box.expandByObject(mesh);
				const { out } = node.userData;
				const { middle } = about[name];
				found = {
					name,
					node,
					meshes,
					center: middle ? node.localToWorld(new Vector3(...middle)) : box.getCenter(new Vector3()),
					radius: middle ? 0.1 : Math.max(...box.getSize(size).toArray()) / 2,
					half: middle
						? new Vector3(0.05, 0.05, 0.05)
						: box.getSize(new Vector3()).multiplyScalar(0.5),
					out: Array.isArray(out) ? new Vector3().fromArray(out) : undefined
				};
				const group = groupOf(node);
				if (group) needed.add(group);
			}
			parts.set(name, found);
			return found;
		};
		const partsOf = (names: PartName[] = []) => names.flatMap((name) => part(name) ?? []);

		const lit = partsOf(
			view.highlight?.filter((name) => !view.off?.includes(name) || view.move?.part === name)
		);
		const near = view.near && part(view.near);
		partsOf(view.show);
		const moving = view.move && part(view.move.part);
		const off = partsOf(view.off).filter((it) => !lit.includes(it));
		// Open, the hood hangs over the rear half of the bay.
		const over = view.camera === 'bay' && view.open?.includes('hood') ? (['hood'] as const) : [];
		const ghosts = partsOf([...(view.ghost ?? []), ...over]).filter((it) => !lit.includes(it));
		const plugs = lit.some(({ name }) => alike.includes(name)) ? partsOf(alike) : [];

		// The jack is under the car once it's up, so that's what lifting looks like.
		const jacks = (['front', 'rear'] as const).filter(
			(end) => view.near === `jack-point-${end}` || view.move?.part === `jack-point-${end}`
		);
		const ends = view.raised === 'all' ? ['front', 'rear'] : [view.raised];
		for (const end of ['front', 'rear'] as const)
			raise[end] = ends.includes(end) || jacks.includes(end) ? lifted : 0;
		for (const tool of tools) {
			const front = /-(front|fl|fr)$/.test(tool.name);
			const end = front ? 'front' : 'rear';
			const wanted = tool.name.startsWith('floor-jack') ? jacks.includes(end) : ends.includes(end);
			show(tool, wanted);
			if (wanted) needed.add(groupOf(tool)!);
		}
		if (view.camera.startsWith('under')) needed.add('workshop-under').add('workshop-bay');
		const isWheel = ({ name }: Part) => /^wheel-[fr][lr]$/.test(name);
		if ([...off, ...ghosts].some(isWheel)) needed.add('workshop-wheels');
		for (const group of needed)
			for (const name of groups.get(group)?.userData.replaces ?? []) {
				const node = find(name);
				if (node) show(node, false);
			}

		// Off its place, there's more to fit in.
		const straight = moving && view.move && !/en$/.test(view.move.way) ? moving : undefined;
		const pulled = !view.move && near && about[near.name].pulled ? near : undefined;
		const away = [straight, pulled].find((it) => it && it === near)?.out;
		const plugBox = box.makeEmpty();
		for (const plug of plugs) plugBox.expandByPoint(plug.center);
		const focus = plugs.length
			? { center: plugBox.getCenter(new Vector3()), radius: 0.2 }
			: near && {
					center: away ? near.center.clone().addScaledVector(away, 0.6) : near.center,
					radius: Math.max(near.radius, about[near.name].room ?? 0) + (away?.length() ?? 0) * 0.4
				};
		const from = sideView(
			view.camera,
			wide,
			focus && {
				at: focus.center.toArray(),
				radius: focus.radius,
				from: (view.near && about[view.near].from) || (plugs[0] && about[plugs[0].name].from)
			}
		);
		if (moving && view.move && !plugs.length)
			Object.assign(from, angleFor(from, moving, view.move.way));
		if (straight && !focus) from.span = [from.span[0] * 1.2, from.span[1] * 1.2];
		const span = Math.min(...from.span);

		for (const { node, name } of off) {
			show(node, false);
			const corner = name.match(/^wheel-([fr][lr])$/)?.[1];
			const nuts = corner && find(corner === 'fl' ? 'wheel-nuts' : `wheel-nuts-${corner}`);
			if (nuts && !lit.some(({ node }) => node === nuts)) show(nuts, false);
		}
		const inTheWay = [
			...(view.near ? (about[view.near].behind ?? []) : []),
			// The boot's floor is one with the cabin's walls.
			...(view.open?.includes('load-floor') ? ['lining'] : [])
		].flatMap((name) => find(name) ?? []);
		for (const meshes of [...ghosts.map((it) => it.meshes), ...inTheWay.map(meshesIn)])
			for (const mesh of meshes) {
				// `lamps.ts` works on its own materials.
				if (mesh.name.startsWith('lamp-')) continue;
				const { material, renderOrder } = mesh;
				mesh.material = ghost;
				mesh.renderOrder = order.ghost;
				undo.push(() => Object.assign(mesh, { material, renderOrder }));
			}
		for (const it of lit) {
			light(it.meshes, [glow, through]);
			// The place goes along when the part moves.
			const at = it.node.worldToLocal(onMesh(it.meshes, it.center));
			if (about[it.name].name) named.push({ text: about[it.name].name, on: it.node, at });
			for (const mark of (it.node.userData.marks as { text: string; at: number[] }[]) ?? [])
				if (near === it)
					named.push({
						text: mark.text,
						on: it.node,
						at: new Vector3().fromArray(mark.at),
						kind: 'mark'
					});
			if (it.node.userData.approximate) approximate = true;
		}
		for (const it of plugs)
			if (!lit.includes(it))
				named.push({
					text: about[it.name].name,
					on: it.node,
					at: it.node.worldToLocal(onMesh(it.meshes, it.center)),
					kind: 'other'
				});
		if (lit.some(({ name }) => name === 'jack-point-rear'))
			for (const node of notForLifting) {
				const meshes = meshesIn(node);
				light(meshes, [wrong]);
				// Its own origin is in the middle of the beam.
				const at = new Vector3();
				named.push({ text: 'Not here', on: node, at, kind: 'wrong' });
			}
		if (pulled?.out) {
			const { node } = pulled;
			const from = node.position.clone();
			node.position.add(pulled.out);
			undo.push(() => node.position.copy(from));
		}
		if (moving && view.move) drawArrow(moving, view.move.way, span);
		played = 0;
		push?.(1);

		// The camera goes up with what it looks at.
		const [x, y, z] = from.at;
		return { ...from, at: [x, y + heightAt(z, raise.front, raise.rear), z] };
	}

	return {
		raise,
		get approximate() {
			return approximate;
		},
		needs: (group) => needed.has(group),
		set(picture, wide) {
			clear();
			if (!picture) return undefined;
			// Everything is measured on a flat car, and moves with it afterward.
			const [y, tilt] = [car.position.y, car.rotation.x];
			car.position.y = car.rotation.x = 0;
			car.updateMatrixWorld(true);
			const view = build(picture, wide);
			car.position.y = y;
			car.rotation.x = tilt;
			car.updateMatrixWorld(true);
			return view;
		},
		stand(front, rear) {
			const angle = Math.asin((front - rear) / (axles.front - axles.rear));
			car.rotation.x = -angle;
			car.position.y = rear - Math.sin(angle) * axles.rear;
		},
		step(elapsedMs, still) {
			if (!push || still || played >= strokes * strokeMs) return false;
			played = Math.min(strokes * strokeMs, played + elapsedMs);
			push(share());
			return true;
		},
		anchors(camera, width, height) {
			const spot = new Vector3();
			return named.map(({ text, on, at, kind }) => {
				on.localToWorld(spot.copy(at)).project(camera);
				return {
					text,
					kind,
					x: ((spot.x + 1) / 2) * width,
					y: ((1 - spot.y) / 2) * height,
					side: spot.x < 0 ? -1 : 1
				};
			});
		},
		dispose() {
			clear();
			for (const item of owned) item.dispose();
		}
	};
}

/** The point of a part that's nearest to its middle: a pair of lamps has nothing there, and a line should end on something. */
function onMesh(meshes: Mesh[], middle: Vector3): Vector3 {
	const [spot, best] = [new Vector3(), middle.clone()];
	let nearest = Infinity;
	for (const mesh of meshes) {
		if (!mesh.visible && meshes.length > 1 && !mesh.name.startsWith('lamp-')) continue;
		const { position } = mesh.geometry.attributes;
		for (let i = 0; i < position.count; i++) {
			mesh.localToWorld(spot.fromBufferAttribute(position, i));
			const far = spot.distanceToSquared(middle);
			if (far >= nearest) continue;
			nearest = far;
			best.copy(spot);
		}
	}
	return best;
}

/** The nuts, the hub, and the valve are on the wheel that fills the picture, also outside of a round. */
function turnAt({ view, turn }: Picture): Turn {
	const corner = view.near?.match(/^wheel-([fr])([lr])$/);
	return corner ? { ...turn, x: corner[2] === 'r', z: corner[1] === 'r' } : turn;
}

/** The model has one valve, front left. The right wheels are the left ones, turned around. */
function addValves(find: (name: string) => Object3D | undefined) {
	const valve = find('tire-valve');
	for (const corner of ['fr', 'rl', 'rr']) {
		const wheel = find(`wheel-${corner}`);
		if (!valve || !wheel || find(`tire-valve-${corner}`)) continue;
		const copy = valve.clone();
		copy.name = `tire-valve-${corner}`;
		if (corner.endsWith('r')) {
			copy.position.set(-copy.position.x, copy.position.y, -copy.position.z);
			copy.rotation.y += Math.PI;
		}
		wheel.add(copy);
	}
}

/** The line a part moves along, or its bolts turn around, from the head toward whoever turns it. */
function axisOf(part: Part, twist: boolean): Vector3 {
	if (twist && about[part.name].boltsInside)
		return new Vector3(-Math.sign(part.center.x) || 1, 0, 0);
	return part.out?.clone().normalize() ?? up.clone();
}

/** Along the line of sight, an arrow is a dot, and across it, a bolt's turn is a dash. Then the camera steps aside. */
function angleFor({ azimuth, elevation }: View, part: Part, way: Way): Partial<View> {
	const twist = way === 'loosen' || way === 'tighten';
	if (fixedWays[way]) return {};
	const line = axisOf(part, twist);
	const flat = Math.cos(elevation);
	const sight = new Vector3(
		Math.sin(azimuth) * flat,
		Math.sin(elevation),
		Math.cos(azimuth) * flat
	);
	const along = Math.abs(sight.dot(line));
	const degrees = Math.PI / 180;
	const side = Math.sign(azimuth) || 1;
	if (!twist && along > 0.8 && Math.abs(line.x) > 0.7)
		return { azimuth: side * (part.center.z > 0 ? 38 : 142) * degrees };
	if (twist && along < 0.5)
		return Math.abs(line.y) > 0.7
			? { elevation: Math.sign(elevation) * 48 * degrees }
			: { azimuth: (Math.sign(line.x) || side) * 58 * degrees };
	return {};
}

const heightAt = (z: number, front: number, rear: number) =>
	rear + ((front - rear) * (z - axles.rear)) / (axles.front - axles.rear);
