/**
 * The WebGL half of `CarView.svelte`, behind a dynamic import. It draws a frame only when something changed: there's
 * no loop running on a still car. Adapted from PersonalCRM's `web/src/lib/car/scene.ts`.
 */
import {
	ACESFilmicToneMapping,
	BoxGeometry,
	CanvasTexture,
	Color,
	DirectionalLight,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	MeshStandardMaterial,
	PerspectiveCamera,
	PlaneGeometry,
	PMREMGenerator,
	Quaternion,
	Scene,
	Vector3,
	WebGLRenderer,
	type Object3D
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { openings, type Openness, type OpeningNode } from '../logic/doors';
import { distance, ease, nearestTurn, turned, verticalFovDegrees, type View } from './camera';
import modelUrl from './prius-plus.glb?url';

/** What the model file says about its author. The license wants it shown. */
export interface ModelCredit {
	title?: string;
	author?: string;
	source?: string;
	license?: string;
	changes?: string;
}

export interface Place {
	x: number;
	y: number;
}

export interface CarScene {
	readonly credit: ModelCredit | null;
	setSize(width: number, height: number): void;
	/** Hidden, nothing is drawn; coming back draws the current state once. */
	setVisible(visible: boolean): void;
	/** `jump` skips the easing. */
	setView(view: View, jump: boolean): void;
	setDoors(doors: Record<OpeningNode, Openness>, jump: boolean): void;
	turn(dx: number, dy: number): void;
	dispose(): void;
}

interface Options {
	canvas: HTMLCanvasElement;
	view: View;
	width: number;
	height: number;
	signal: AbortSignal;
	/** After each frame: where each opening is, in CSS pixels. */
	onframe: (places: Record<OpeningNode, Place>) => void;
}

/** Where an opening's label points, in meters: wheels on y = 0, front toward +z, the car's left toward +x. */
const labelSpots: Record<OpeningNode, readonly [number, number, number]> = {
	'door-fl': [0.88, 0.85, 0.5],
	'door-fr': [-0.88, 0.85, 0.5],
	'door-rl': [0.88, 0.85, -0.55],
	'door-rr': [-0.88, 0.85, -0.55],
	tailgate: [0, 1.15, -2.1],
	hood: [0, 0.98, 1.6]
};

interface Hinged {
	node: Object3D;
	axis: Vector3;
	angle: number;
	rest: Quaternion;
	open: number;
	goal: number;
}

/** Throws when WebGL isn't available or the model can't be loaded, with nothing left behind. */
export async function createCarScene(options: Options): Promise<CarScene> {
	const { canvas, signal, onframe } = options;
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
	const scene = new Scene();
	const camera = new PerspectiveCamera(verticalFovDegrees, 1, 0.1, 80);
	const owned: { dispose(): void }[] = [];
	let frame = 0;
	let disposed = false;

	function dispose() {
		if (disposed) return;
		disposed = true;
		cancelAnimationFrame(frame);
		for (const item of owned) item.dispose();
		renderer.dispose();
		// Only a handful of live contexts are allowed, and a removed canvas keeps its own until it's collected.
		renderer.forceContextLoss();
	}

	try {
		renderer.toneMapping = ACESFilmicToneMapping;
		const studio = createStudio(renderer);
		owned.push(studio);
		scene.environment = studio.texture;
		const key = new DirectionalLight('#ffffff', 1.2);
		key.position.set(3, 6, 4);
		scene.add(key);

		const response = await fetch(modelUrl, { signal });
		if (!response.ok) throw new Error(`The car model answered ${response.status}`);
		const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
		const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
		signal.throwIfAborted();

		const materials = createMaterials();
		owned.push(...Object.values(materials));
		gltf.scene.traverse((node) => {
			if (!(node instanceof Mesh)) return;
			owned.push(node.geometry, node.material);
			const kind = kindOf(node);
			node.material = materials[kind];
			node.renderOrder = drawOrder[kind] ?? 0;
			if (/-summer(-|_|$)/.test(node.name)) node.visible = false;
		});
		scene.add(gltf.scene);

		const hinged = new Map<OpeningNode, Hinged>();
		for (const { node: name } of openings) {
			const node = gltf.scene.getObjectByName(name);
			const { hinge, openAngle } = node?.userData ?? {};
			if (!node || !Array.isArray(hinge) || typeof openAngle !== 'number') continue;
			hinged.set(name, {
				node,
				axis: new Vector3().fromArray(hinge).normalize(),
				angle: openAngle,
				rest: node.quaternion.clone(),
				open: 0,
				goal: 0
			});
		}

		const ground = createGround();
		owned.push(...ground.owned);
		scene.add(...ground.meshes);

		const plates = createPlates();
		owned.push(...plates.owned);
		scene.add(plates.front, plates.rear);
		// The rear one hangs on the tailgate, so it goes up with it.
		scene.updateMatrixWorld(true);
		hinged.get('tailgate')?.node.attach(plates.rear);

		let view = options.view;
		let goal = options.view;
		let visible = true;
		let size = { width: options.width || 1, height: options.height || 1 };
		let last = 0;
		const point = new Vector3();
		const swing = new Quaternion();

		const pose = () => {
			for (const { node, axis, angle, rest, open } of hinged.values())
				node.quaternion.copy(rest).premultiply(swing.setFromAxisAngle(axis, angle * open));
		};
		const step = (elapsed: number): boolean => {
			let moving = false;
			const next = (from: number, to: number) => {
				const value = ease(from, to, elapsed);
				if (value !== to) moving = true;
				return value;
			};
			view = {
				azimuth: next(view.azimuth, goal.azimuth),
				elevation: next(view.elevation, goal.elevation),
				zoom: next(view.zoom, goal.zoom)
			};
			for (const part of hinged.values()) part.open = next(part.open, part.goal);
			return moving;
		};
		const draw = (now: number) => {
			cancelAnimationFrame(frame);
			frame = 0;
			const moving = step(last ? Math.min(now - last, 50) : 16);
			last = moving ? now : 0;
			pose();

			const away = distance(view, size.width, size.height);
			const flat = Math.cos(view.elevation) * away;
			camera.position.set(
				Math.sin(view.azimuth) * flat,
				0.7 + Math.sin(view.elevation) * away,
				Math.cos(view.azimuth) * flat
			);
			camera.lookAt(0, 0.7, 0);
			camera.updateMatrixWorld();
			renderer.render(scene, camera);

			const places = {} as Record<OpeningNode, Place>;
			for (const { node } of openings) {
				point.set(...labelSpots[node]).project(camera);
				places[node] = {
					x: ((point.x + 1) / 2) * size.width,
					y: ((1 - point.y) / 2) * size.height
				};
			}
			onframe(places);
			if (moving) invalidate();
		};
		const invalidate = () => {
			if (!disposed && visible && !frame) frame = requestAnimationFrame(draw);
		};
		const setSize = (width: number, height: number) => {
			if (disposed || width === 0 || height === 0) return;
			size = { width, height };
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			// Resizing wipes the canvas, so a turned phone would blink if this waited for the next frame.
			if (visible) draw(performance.now());
		};
		setSize(size.width, size.height);

		return {
			credit: (gltf.asset.extras as ModelCredit | undefined) ?? null,
			setSize,
			setVisible(next) {
				visible = next;
				if (visible) return invalidate();
				cancelAnimationFrame(frame);
				frame = 0;
				last = 0;
			},
			setView(next, jump) {
				goal = nearestTurn(view.azimuth, next);
				if (jump) view = goal;
				invalidate();
			},
			setDoors(doors, jump) {
				for (const [name, part] of hinged) {
					part.goal = doors[name] === 'open' ? 1 : 0;
					if (jump) part.open = part.goal;
				}
				invalidate();
			},
			turn(dx, dy) {
				goal = turned(goal, dx, dy);
				invalidate();
			},
			dispose
		};
	} catch (error) {
		dispose();
		throw error;
	}
}

const kinds = [
	'body',
	'glass',
	'rim',
	'alloy',
	'brake',
	'tire',
	'interior',
	'chrome',
	'lens',
	'bezel',
	'badge',
	'trim'
] as const;
type Kind = (typeof kinds)[number] | 'glassRear' | 'lensRed' | 'lightFront' | 'lightRear';

/**
 * A part's material comes from its name: `glass-rear`, `rim-winter-fl`. A door's parts carry the same words, next to
 * the door's own name. A door without any is paint, and an unknown part is trim, so nothing is ever missing.
 */
function kindOf(mesh: Mesh): Kind {
	const name = mesh.name;
	if (name.includes('glass-rear')) return 'glassRear';
	if (name.includes('lens-red')) return 'lensRed';
	if (name.includes('lights-front')) return 'lightFront';
	if (name.includes('lights-rear')) return 'lightRear';
	const words = name.split(/[-_]/);
	const known = kinds.find((kind) => words.includes(kind));
	if (known) return known;
	return openings.some(({ node }) => name.startsWith(node)) ? 'body' : 'trim';
}

/** What's inside first, then the see-through skins over it. */
const drawOrder: Partial<Record<Kind, number>> = { lens: 3, lensRed: 3, glass: 4, glassRear: 4 };

function createMaterials() {
	const skin = (color: string, opacity: number) =>
		new MeshPhysicalMaterial({
			color,
			roughness: 0.05,
			transparent: true,
			opacity,
			depthWrite: false
		});
	return {
		// Black, as in David's photos: what draws it is the studio's lights in the clear coat.
		body: new MeshPhysicalMaterial({
			color: '#0c0e11',
			metalness: 0.35,
			roughness: 0.38,
			clearcoat: 1,
			clearcoatRoughness: 0.06
		}),
		glass: skin('#0d1114', 0.5),
		// Dark privacy glass from the rear doors back.
		glassRear: skin('#050607', 0.93),
		trim: new MeshStandardMaterial({ color: '#0b0c0d', roughness: 0.7 }),
		tire: new MeshStandardMaterial({ color: '#111213', roughness: 0.9 }),
		// Silver paint: a real metal would mirror the dark room, and look black.
		rim: new MeshStandardMaterial({ color: '#c3c7ca', metalness: 0.55, roughness: 0.36 }),
		alloy: new MeshStandardMaterial({ color: '#5c6064', metalness: 0.6, roughness: 0.45 }),
		brake: new MeshStandardMaterial({ color: '#777b7f', metalness: 0.6, roughness: 0.5 }),
		chrome: new MeshStandardMaterial({ color: '#d5d9dc', metalness: 0.9, roughness: 0.22 }),
		lens: skin('#dfe8ee', 0.16),
		bezel: new MeshStandardMaterial({ color: '#8d9296', metalness: 0.7, roughness: 0.35 }),
		badge: new MeshStandardMaterial({ color: '#2f62a8', metalness: 0.5, roughness: 0.3 }),
		lensRed: skin('#a01218', 0.85),
		interior: new MeshStandardMaterial({ color: '#4b4843', roughness: 1 }),
		// Not lit: nothing tells us whether the lights are on.
		lightFront: new MeshStandardMaterial({ color: '#d8dfe4', roughness: 0.25 }),
		lightRear: new MeshStandardMaterial({ color: '#8f1015', roughness: 0.3 })
	} satisfies Record<Kind, unknown>;
}

/** A dark photo studio with long soft lights: a black car is drawn by what it reflects. */
function createStudio(renderer: WebGLRenderer) {
	const room = new Scene();
	const box = new BoxGeometry();
	const made: MeshBasicMaterial[] = [];
	const add = (color: string, power: number, size: number[], at: number[]) => {
		const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) });
		material.side = 2;
		made.push(material);
		const mesh = new Mesh(box, material);
		mesh.scale.fromArray(size);
		mesh.position.fromArray(at);
		room.add(mesh);
	};
	add('#1c2126', 1, [24, 12, 24], [0, 4, 0]);
	add('#0c0e10', 1, [24, 0.1, 24], [0, -1.9, 0]);
	// Two long strips over the car draw its shoulders and roof, the low ones its flanks and both ends.
	add('#ffffff', 9, [1.1, 0.1, 11], [3.4, 7.5, 0]);
	add('#ffffff', 9, [1.1, 0.1, 11], [-3.4, 7.5, 0]);
	add('#dfeaff', 5, [0.1, 1.1, 14], [11, 2.6, 0]);
	add('#dfeaff', 5, [0.1, 1.1, 14], [-11, 2.6, 0]);
	// Seen from above, upright panels mirror what's below the horizon: without these the flanks are a black hole.
	add('#c8d6e6', 1.1, [0.1, 1.7, 16], [10, -0.9, 0]);
	add('#c8d6e6', 1.1, [0.1, 1.7, 16], [-10, -0.9, 0]);
	add('#c8d6e6', 0.8, [14, 1.7, 0.1], [0, -0.9, 10]);
	add('#c8d6e6', 0.8, [14, 1.7, 0.1], [0, -0.9, -10]);
	add('#ffffff', 5, [9, 1.2, 0.1], [0, 3, 11]);
	add('#ffffff', 5, [9, 1.2, 0.1], [0, 3, -11]);
	const pmrem = new PMREMGenerator(renderer);
	const target = pmrem.fromScene(room, 0.02);
	pmrem.dispose();
	box.dispose();
	for (const material of made) material.dispose();
	return target;
}

/** A pool of light on the floor, so a black car has an outline, and a soft shadow under it. */
function createGround() {
	const patch = (
		width: number,
		length: number,
		color: string,
		stops: [number, number][],
		order: number
	) => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 256;
		const context = canvas.getContext('2d')!;
		const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
		for (const [at, alpha] of stops) gradient.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
		context.fillStyle = gradient;
		context.fillRect(0, 0, 256, 256);
		const map = new CanvasTexture(canvas);
		const geometry = new PlaneGeometry(width, length);
		const material = new MeshBasicMaterial({
			map,
			color,
			transparent: true,
			depthWrite: false,
			toneMapped: false
		});
		const mesh = new Mesh(geometry, material);
		mesh.rotation.x = -Math.PI / 2;
		mesh.position.y = 0.001 * order;
		mesh.renderOrder = order - 10;
		return { mesh, owned: [map, geometry, material] };
	};
	const pool = patch(
		9,
		11,
		'#56616b',
		[
			[0, 0.75],
			[0.45, 0.42],
			[0.75, 0.12],
			[1, 0]
		],
		1
	);
	const shadow = patch(
		2.9,
		5.9,
		'#000000',
		[
			[0, 0.95],
			[0.6, 0.75],
			[1, 0]
		],
		2
	);
	return { meshes: [pool.mesh, shadow.mesh], owned: [...pool.owned, ...shadow.owned] };
}

/** Blank plates in their holders. The number stays out of the repo and the app. */
function createPlates() {
	const face = new MeshStandardMaterial({ color: '#d9dbda', roughness: 0.8 });
	const holder = new MeshStandardMaterial({ color: '#0c0c0c', roughness: 0.8 });
	const plane = new PlaneGeometry(0.52, 0.11);
	const box = new BoxGeometry(0.535, 0.125, 0.03);
	const plate = (y: number, z: number, lean: number, turn: number) => {
		const back = new Mesh(box, holder);
		back.position.set(0, y, z);
		back.rotation.set(-lean, turn, 0);
		const front = new Mesh(plane, face);
		front.position.z = 0.016;
		back.add(front);
		return back;
	};
	return {
		front: plate(0.488, 2.323, 0.06, 0),
		rear: plate(0.877, -2.172, 0, Math.PI),
		owned: [face, holder, plane, box]
	};
}
