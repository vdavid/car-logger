/**
 * The WebGL half of `CarView.svelte`, behind a dynamic import. It draws a frame only when something changed. The one
 * exceptions, at 30 frames a second or less, are energy flowing in the glass car, and on the painted one a turn
 * signal, wipers, and a belt that reminds.
 */
import {
	ACESFilmicToneMapping,
	BoxGeometry,
	CanvasTexture,
	Color,
	DirectionalLight,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	MeshStandardMaterial,
	PerspectiveCamera,
	Plane,
	PlaneGeometry,
	PMREMGenerator,
	PointLight,
	Scene,
	Vector3,
	WebGLRenderer,
	type Material,
	type Object3D
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { openings, type Openness, type OpeningNode } from '../logic/doors';
import { corners, type LivingCar } from '../logic/living';
import { blink, frameMs, nag, wipe } from '../logic/rhythm';
import {
	distance,
	ease,
	flight,
	middle,
	nearestTurn,
	turned,
	verticalFovDegrees,
	type Stand,
	type View
} from './camera';
import { anchors, createHybrid, glass, type EnergyPicture, type Hybrid } from './hybrid';
import type { Anchor } from './labels';
import type { Picture } from '../logic/guide';
import { createGuide } from './guide';
import { createLamps } from './lamps';
import { createPeople } from './people';
import { createPlaces } from './places';
import { createRoad } from './road';
import type { Road } from '../logic/road';
import { createPlates } from './plate';
import modelUrl from '../../model/prius-plus.glb?url';

/** What the model file says about its author. The license wants it shown. */
export interface CarScene {
	/** `same` keeps the car as big as it was, for a flight that starts from there. */
	setSize(width: number, height: number, same?: boolean): void;
	/** Hidden, nothing is drawn; coming back draws the current state once. */
	setVisible(visible: boolean): void;
	/** `jump` skips the way there. With `ms`, it's one slow move of that length. */
	setView(view: View, jump: boolean, ms?: number): void;
	/** The road ahead, for as long as `on`. `still` as below. */
	setRoad(road: Road, on: boolean, still: boolean): void;
	setDoors(doors: Record<OpeningNode, Openness>, jump: boolean): void;
	/** `jump` skips the easing, `still` stops everything that repeats. */
	setLiving(state: LivingCar, jump: boolean, still: boolean): void;
	/** The roof comes off, for a look at the seats. */
	setCabin(open: boolean, jump: boolean): void;
	/** Black paint, or glass with the hybrid system inside. */
	setLook(look: Look): void;
	/** `still` stops the flows from moving. */
	setEnergy(picture: EnergyPicture, still: boolean): void;
	/** The light on the floor; without a color it's the studio's own. */
	setFloor(color: string | undefined): void;
	/** A step of a maintenance guide, camera and all. `null` ends it. `still`: no way there, and no moving arrow. */
	setGuide(picture: Picture | null, wide: boolean, still: boolean): void;
	turn(dx: number, dy: number): void;
	dispose(): void;
}

/** Plastic, and the insides of panels. */
const darkness = '#0e0f10';
/** From one step's picture to the next. */
const guideMs = 1000;

export type Look = 'painted' | 'glass';

interface Options {
	canvas: HTMLCanvasElement;
	/** What's on the license plates; '' leaves them blank. */
	plate: string;
	view: View;
	width: number;
	height: number;
	signal: AbortSignal;
	/** After each frame that moved the camera or a door: where the glass look's parts are in the picture, or the car's places. */
	onmove: (anchors: Anchor[], approximate: boolean) => void;
	/** Holds everything that repeats at this many seconds in, for stills. */
	hold?: number;
}

/** Turns around its hinge: a door, a pane on its curve, a wiper. */
interface Turning {
	node: Object3D;
	axis: Vector3;
	angle: number;
	open: number;
	goal: number;
}
interface Hinged extends Turning {
	/** Its dark back, and the frame it leaves on the car. Closed, they show as a thin line, so they're hidden. */
	insides: Object3D[];
}
const turnTo = ({ node, axis, angle }: Turning, open: number) =>
	node.quaternion.setFromAxisAngle(axis, angle * open);

/** Folds one of the model's seats, 0 upright to 1 flat: its back turns and sinks, its cushion and headrest shift. */
function folding(seat: Object3D) {
	const parts: ((t: number) => void)[] = [];
	seat.traverse((node) => {
		const { hinge, openAngle, move } = node.userData;
		const axis = Array.isArray(hinge) && new Vector3().fromArray(hinge);
		const way = Array.isArray(move) && new Vector3().fromArray(move);
		const from = node.position.clone();
		if (axis) parts.push((t) => node.quaternion.setFromAxisAngle(axis, openAngle * t));
		if (way) parts.push((t) => node.position.copy(from).addScaledVector(way, t));
	});
	return (t: number) => parts.forEach((part) => part(t));
}

const noLife: LivingCar = {
	windows: {},
	lamps: {},
	turn: 'off',
	seats: {},
	wipers: { front: false, rear: false },
	steering: 0
};

/** Throws when WebGL isn't available or the model can't be loaded, with nothing left behind. */
export async function createCarScene(options: Options): Promise<CarScene> {
	const { canvas, signal } = options;
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
	const scene = new Scene();
	const camera = new PerspectiveCamera(verticalFovDegrees, 1, 0.3, 140);
	const owned: { dispose(): void }[] = [];
	let frame = 0;
	let timer = 0;
	let disposed = false;

	function dispose() {
		if (disposed) return;
		disposed = true;
		cancelAnimationFrame(frame);
		clearTimeout(timer);
		for (const item of owned) item.dispose();
		renderer.dispose();
		// Only a handful of live contexts are allowed, and a removed canvas keeps its own until it's collected.
		renderer.forceContextLoss();
	}

	try {
		renderer.toneMapping = ACESFilmicToneMapping;
		renderer.localClippingEnabled = true;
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
		const glassMaterials = createGlass();
		owned.push(...Object.values(materials), ...Object.values(glassMaterials));
		const skins: Skin[] = [];
		const lampMeshes: Mesh[] = [];
		// The workshop's parts bring their own colors, and cost nothing until something shows their group.
		const workshop = new Map<string, Object3D>();
		const ours = new Set<Object3D>();
		gltf.scene.traverse((node) => {
			if (!node.userData.workshop) return;
			workshop.set(node.name, node);
			node.visible = false;
			node.traverse((part) => ours.add(part));
		});
		gltf.scene.traverse((node) => {
			if (!(node instanceof Mesh)) return;
			if (ours.has(node)) return void owned.push(node.geometry, node.material);
			owned.push(node.geometry, node.material);
			if (node.name.startsWith('lamp-')) return void lampMeshes.push(node);
			if (node.name === 'person') return;
			const kind = kindOf(node);
			node.material = materials[kind];
			node.renderOrder = drawOrder[kind] ?? 0;
			if (/-summer(-|_|$)/.test(node.name)) node.visible = false;
			// Insides show with their open door only, in the painted car.
			else if (kind !== 'inner' && kind !== 'opening' && kind !== 'edge')
				skins.push(skinOf(node, kind, glassMaterials));
		});
		// Only the nearest skin shows: its depth goes in after everything inside, or dozens of sheets add up to fog.
		for (const skin of skins) {
			if (skin.glass !== glassMaterials.shell) continue;
			skin.depth = new Mesh(skin.mesh.geometry, glassMaterials.depth);
			skin.depth.renderOrder = glassOrder.depth;
			skin.depth.visible = false;
			skin.mesh.add(skin.depth);
		}
		scene.add(gltf.scene);
		const car = gltf.scene;

		const find = (name: string) => gltf.scene.getObjectByName(name);
		const turning = (name: string): Turning | undefined => {
			const node = find(name);
			const { hinge, openAngle } = node?.userData ?? {};
			if (!node || !Array.isArray(hinge) || typeof openAngle !== 'number') return;
			const axis = new Vector3().fromArray(hinge).normalize();
			return { node, axis, angle: openAngle, open: 0, goal: 0 };
		};
		const hinged = new Map<OpeningNode, Hinged>();
		for (const { node: name } of openings) {
			const part = turning(name);
			const insides = [`inner-${name}`, `opening-${name}`]
				.map(find)
				.filter((inside) => inside !== undefined);
			if (part) hinged.set(name, { ...part, insides });
		}
		const panes = corners.map((corner) => ({
			corner,
			part: turning(`window-${corner}`),
			edge: find(`edge-window-${corner}`)
		}));
		const wipers = [
			{ end: 'front', part: turning('wiper-left') },
			{ end: 'front', part: turning('wiper-right') },
			{ end: 'rear', part: turning('wiper-rear') }
		] as const;
		const thirdRow = [find('seat-3l'), find('seat-3r')].map((seat) =>
			seat ? folding(seat) : undefined
		);

		const ground = createGround();
		owned.push(...ground.owned);
		scene.add(...ground.meshes);

		const plates = createPlates(options.plate, renderer.capabilities.getMaxAnisotropy());
		owned.push(...plates.owned);
		scene.add(plates.front, plates.rear);
		// The rear one hangs on the tailgate, so it goes up with it.
		scene.updateMatrixWorld(true);
		hinged.get('tailgate')?.node.attach(plates.rear);
		car.attach(plates.front);

		const wheels = steerable(gltf.scene);
		const lamps = createLamps(gltf.scene, lampMeshes);
		owned.push(lamps);
		scene.add(lamps.floor);
		const figure = find('person');
		const people = figure instanceof Mesh ? createPeople(figure) : undefined;
		if (people) {
			owned.push(people);
			scene.add(people.group);
		}
		const road = createRoad();
		owned.push(road);
		scene.add(road.group);
		const placesOf = createPlaces(gltf.scene);
		// Always there, since a light that comes and goes would rebuild every material.
		const cabinLight = new PointLight('#ffd2a0', 0, 3.2, 1.6);
		cabinLight.position.set(0, 1.42, -0.35);
		scene.add(cabinLight);

		// A lamp in the hand of whoever looks under the car or into the bay. Always there, for the same reason.
		const torch = new DirectionalLight('#ffffff', 0);
		scene.add(torch, torch.target);
		const guide = createGuide(car);
		owned.push(guide);
		/** What a guide opens besides the doors, once the model has it: so far the glove box. The third row is folded anyway. */
		const flaps = new Map<string, Turning>();
		const gloveBox = turning('glove-box');
		if (gloveBox) flaps.set('glove-box', gloveBox);
		const secondRow = ['seat-2l', 'seat-2c', 'seat-2r'].flatMap((name) => find(name) ?? []);
		const foldSecond = secondRow.map(folding);
		const folded = { now: 0, goal: 0 };
		let guiding = false;
		/** Reduced motion: the guide's arrow stands still. */
		let resting = false;
		const raised = { front: 0, rear: 0 };

		let look: Look = 'painted';
		let hybrid: Hybrid | undefined;
		let picture: EnergyPicture = { flows: {}, lit: {}, kw: 0 };
		let still = false;
		let floor: string | undefined;
		let life = noLife;
		/** Reduced motion: lamps are lit without blinking, and nothing swings. */
		let calm = false;
		/** When each of them started, by the page's clock. */
		const since = { turn: 0, nag: 0, wipe: 0 };
		/** The seats whose belts remind. */
		let nagging: string[] = [];
		let steering = 0;
		/** 1 with the roof off. */
		let cut = 0;
		let cutGoal = 0;
		const setCut = createCut(materials);

		let view = options.view;
		let goal = options.view;
		let at = [...(options.view.at ?? middle)];
		let away = distance(options.view, options.width || 1, options.height || 1);
		/** The slow move the camera is on. */
		let flying: { from: Stand; since: number; ms: number } | undefined;
		let roadGoal = 0;
		let visible = true;
		let size = { width: options.width || 1, height: options.height || 1 };
		let last = 0;

		const pose = () => {
			const painted = look === 'painted';
			for (const part of hinged.values()) {
				turnTo(part, part.open);
				// With the roof off, they're what's between a door's skin and its lining.
				for (const inside of part.insides) inside.visible = (part.open > 0 || cut > 0) && painted;
			}
			const bayOpen = painted && (hinged.get('hood')?.open ?? 0) > 0;
			for (const [name, group] of workshop)
				group.visible = painted && (guide.needs(name) || (bayOpen && /-(bay|cowl)$/.test(name)));
			for (const { part, edge } of panes) {
				if (part) turnTo(part, part.open);
				// Closed, it's in its seal, and right down, in the door.
				if (part && edge) edge.visible = part.open > 0 && part.open < 1 && painted;
			}
			for (const part of flaps.values()) turnTo(part, part.open);
			for (const fold of foldSecond) fold(folded.now);
			guide.stand(raised.front, raised.rear);
			for (const wheel of wheels) wheel.rotation.y = (steering * Math.PI) / 180;
			// It's folded into the boot floor, and only stands up to show who could sit there.
			for (const fold of thirdRow) fold?.(1 - cut);
			for (const { part } of wipers) if (part) part.node.visible = cut === 0;
			setCut(cut);
			if (people) people.group.visible = painted;
		};
		/** Poses what repeats, and says in how many milliseconds it looks different. */
		const beat = (now: number): number => {
			const painted = look === 'painted';
			const runs = painted && !calm;
			let wait = Infinity;
			const play = <T extends { next: number }>(rhythm: (ms: number) => T, start: number): T => {
				const one = rhythm(options.hold === undefined ? now - start : options.hold * 1000);
				wait = Math.min(wait, one.next);
				return one;
			};
			const signals = life.turn !== 'off';
			lamps.set(life, signals ? (runs ? play(blink, since.turn).level : 1) : 0, painted);
			for (const { end, part } of wipers) {
				if (!part) continue;
				if (life.wipers[end] && runs && cut === 0) part.open = play(wipe, since.wipe).angle;
				turnTo(part, part.open);
			}
			people?.set(life.seats, nagging.length && runs ? play(nag, since.nag).worn : 0);
			cabinLight.intensity = life.lamps.cabin && painted ? 2.6 : 0;
			return options.hold === undefined ? wait : Infinity;
		};
		const step = (elapsed: number, now: number): boolean => {
			let moving = false;
			const next = (from: number, to: number) => {
				const value = ease(from, to, elapsed);
				if (value !== to) moving = true;
				return value;
			};
			const there = {
				azimuth: goal.azimuth,
				elevation: goal.elevation,
				away: distance(goal, size.width, size.height),
				at: goal.at ?? middle
			};
			if (flying) {
				const t = Math.min(1, (now - flying.since) / flying.ms);
				const stand = flight(flying.from, there, t);
				view = { azimuth: stand.azimuth, elevation: stand.elevation, zoom: goal.zoom };
				away = stand.away;
				at = [...stand.at];
				if (t === 1) flying = undefined;
			} else {
				view = {
					azimuth: next(view.azimuth, there.azimuth),
					elevation: next(view.elevation, there.elevation),
					zoom: goal.zoom
				};
				away = next(away, there.away);
				at = at.map((value, axis) => next(value, there.at[axis]));
			}
			for (const part of hinged.values()) part.open = next(part.open, part.goal);
			for (const { part } of panes) if (part) part.open = next(part.open, part.goal);
			for (const { end, part } of wipers)
				if (part && (!life.wipers[end] || calm || cut > 0)) part.open = next(part.open, 0);
			steering = next(steering, life.steering);
			cut = next(cut, cutGoal);
			for (const part of flaps.values()) part.open = next(part.open, part.goal);
			folded.now = next(folded.now, folded.goal);
			raised.front = next(raised.front, guide.raise.front);
			raised.rear = next(raised.rear, guide.raise.rear);
			return moving;
		};
		let moved = true;
		const draw = (now: number) => {
			cancelAnimationFrame(frame);
			clearTimeout(timer);
			frame = timer = 0;
			const elapsed = last ? Math.min(now - last, 50) : 16;
			const moving = step(elapsed, now);
			const gliding =
				road.step(look === 'painted' ? roadGoal : 0, elapsed) ||
				!!flying ||
				// The arrow starts once the camera is there.
				(guiding && guide.step(elapsed, resting || options.hold !== undefined));
			const glassy = look === 'glass';
			const fading = glassy && !!hybrid && !still && hybrid.step(elapsed);
			const flowing = glassy && !!hybrid && !still && hybrid.flowing();
			last = moving || gliding || fading || flowing ? now : 0;
			pose();
			const beats = beat(now);

			const flat = Math.cos(view.elevation) * away;
			camera.position.set(
				at[0] + Math.sin(view.azimuth) * flat,
				at[1] + Math.sin(view.elevation) * away,
				at[2] + Math.cos(view.azimuth) * flat
			);
			camera.lookAt(at[0], at[1], at[2]);
			camera.updateMatrixWorld();
			torch.position.copy(camera.position);
			torch.target.position.set(at[0], at[1], at[2]);
			torch.target.updateMatrixWorld();
			renderer.render(scene, camera);
			if (moving || flying || moved)
				options.onmove(
					glassy
						? project()
						: guiding
							? guide.anchors(camera, size.width, size.height)
							: placesOf(camera, size.width, size.height, cutGoal === 1),
					guiding && guide.approximate
				);
			moved = moving || !!flying;
			if (moving) invalidate();
			else {
				// Drawing on every screen refresh would drain the phone for movements nobody could tell apart.
				const wait = Math.min(beats, fading || flowing || gliding ? frameMs : Infinity);
				if (wait < Infinity) timer = window.setTimeout(invalidate, wait - 6);
			}
		};
		const spot = new Vector3();
		const project = (): Anchor[] =>
			Object.entries(anchors).map(([part, { text, at }]) => {
				spot.copy(at).project(camera);
				return {
					text,
					lit: !!picture.lit[part as keyof typeof anchors],
					side: Math.sign(at.x * Math.cos(view.azimuth)) || 1,
					x: ((spot.x + 1) / 2) * size.width,
					y: ((1 - spot.y) / 2) * size.height
				};
			});
		const invalidate = () => {
			if (!disposed && visible && !frame) frame = requestAnimationFrame(draw);
		};
		const paintFloor = () => ground.paint(look === 'glass' ? '#3b454e' : floor);
		const setSize = (width: number, height: number, same = false) => {
			if (disposed || width === 0 || height === 0) return;
			const scale = height / size.height;
			size = { width, height };
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			if (same) {
				away *= scale;
				if (flying) flying.from.away *= scale;
			} else if (!flying) away = distance(goal, width, height);
			moved = true;
			// Resizing wipes the canvas, so a turned phone would blink if this waited for the next frame.
			if (visible) draw(performance.now());
		};
		const setView: CarScene['setView'] = (next, jump, ms) => {
			goal = nearestTurn(view.azimuth, next);
			// A change on the way there only moves the flight's end.
			if (jump) flying = undefined;
			else if (ms) {
				const { azimuth, elevation } = view;
				flying = { from: { azimuth, elevation, away, at }, since: performance.now(), ms };
			}
			if (jump) {
				view = goal;
				at = [...(goal.at ?? middle)];
				away = distance(goal, size.width, size.height);
				moved = true;
			}
			invalidate();
		};
		setSize(size.width, size.height);

		return {
			setSize,
			setVisible(next) {
				visible = next;
				if (visible) return invalidate();
				cancelAnimationFrame(frame);
				clearTimeout(timer);
				frame = timer = 0;
				last = 0;
			},
			setView,
			setLook(next) {
				if (next === look) return;
				look = next;
				const glassy = look === 'glass';
				if (glassy && !hybrid) {
					hybrid = createHybrid();
					owned.push(hybrid);
					scene.add(hybrid.group);
					hybrid.set(picture, true);
				}
				if (hybrid) hybrid.group.visible = glassy;
				for (const skin of skins) wear(skin, glassy);
				plates.front.visible = plates.rear.visible = !glassy;
				paintFloor();
				moved = true;
				invalidate();
			},
			setEnergy(next, stopped) {
				picture = next;
				still = stopped;
				hybrid?.set(picture, still || look !== 'glass');
				moved = true;
				if (look === 'glass') invalidate();
			},
			setFloor(color) {
				if (floor === color) return;
				floor = color;
				paintFloor();
				invalidate();
			},
			setDoors(doors, jump) {
				for (const [name, part] of hinged) {
					part.goal = doors[name] === 'open' ? 1 : 0;
					if (jump) part.open = part.goal;
				}
				invalidate();
			},
			setLiving(next, jump, stopped) {
				const now = performance.now();
				const nags = Object.entries(next.seats).flatMap(([seat, { nags }]) => (nags ? seat : []));
				// Someone new without a belt starts the reminder again. One less doesn't.
				if (nags.some((seat) => !nagging.includes(seat))) since.nag = now;
				nagging = nags;
				if (life.turn === 'off') since.turn = now;
				if (!life.wipers.front && !life.wipers.rear) since.wipe = now;
				life = next;
				calm = stopped;
				for (const { corner, part } of panes) {
					if (!part) continue;
					part.goal = next.windows[corner] ?? 0;
					if (jump) part.open = part.goal;
				}
				if (jump) steering = next.steering;
				invalidate();
			},
			setCabin(open, jump) {
				cutGoal = open ? 1 : 0;
				if (jump) cut = cutGoal;
				moved = true;
				invalidate();
			},
			setRoad(next, on, stopped) {
				road.set(next, stopped);
				roadGoal = on ? 1 : 0;
				if (on || road.group.visible) invalidate();
			},
			setGuide(picture, wide, stopped) {
				const to = guide.set(picture, wide);
				const { open = [], camera: side } = picture?.view ?? {};
				if (picture || guiding) {
					for (const [name, part] of [...hinged, ...flaps]) {
						part.goal = open.some((it) => it === name) ? 1 : 0;
						if (stopped) part.open = part.goal;
					}
					cutGoal = side === 'cabin' ? 1 : 0;
					folded.goal = open.includes('seats-row2-folded') ? 1 : 0;
				}
				// Coming and going, nobody sees the car, so it's there at once.
				if (stopped || !picture || !guiding) {
					cut = cutGoal;
					folded.now = folded.goal;
					Object.assign(raised, guide.raise);
				}
				guiding = !!picture;
				resting = stopped;
				const under = !!side?.startsWith('under');
				torch.intensity = under ? 4 : guiding ? 2.4 : 0;
				// Black plastic in the dark shows nothing.
				for (const paint of [materials.trim, materials.opening, materials.inner])
					paint.color.set(under ? '#3a4046' : darkness);
				if (to) setView(to, stopped, guideMs);
				moved = true;
				invalidate();
			},
			turn(dx, dy) {
				if (goal.fixed) return;
				flying = undefined;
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

/** Puts each front wheel, tire and all, on an upright axis through its middle. */
function steerable(car: Object3D): Object3D[] {
	return ['fl', 'fr'].map((corner) => {
		const parts = car.children.filter(
			({ name }) => name === `wheel-${corner}` || name === `brake-${corner}`
		);
		const wheel = new Group();
		wheel.position.set(corner === 'fl' ? 0.74 : -0.74, 0.32, 1.416);
		car.add(wheel);
		wheel.updateMatrixWorld(true);
		for (const part of parts) wheel.attach(part);
		return wheel;
	});
}

/** Cuts the car open above the window line, between the mirrors. 0 leaves it whole, 1 takes the roof off. */
function createCut(materials: Record<Kind, Material>) {
	// The window line climbs a little toward the rear.
	const top = new Plane(new Vector3(0, -1, -0.036).normalize());
	const inside = 0.735;
	// Only what's behind all four goes: above, between the sides, and not the hood.
	const planes = [
		top,
		new Plane(new Vector3(1, 0, 0), -inside),
		new Plane(new Vector3(-1, 0, 0), -inside),
		new Plane(new Vector3(0, 0, 1), -1.22)
	];
	let active = false;
	return (cut: number) => {
		top.constant = 1.75 - 0.695 * cut;
		if (active === cut > 0) return;
		active = cut > 0;
		for (const material of Object.values(materials)) {
			if (material === materials.interior) continue;
			material.clippingPlanes = active ? planes : null;
			material.clipIntersection = true;
		}
	};
}

const kinds = [
	'body',
	'glass',
	'rim',
	'alloy',
	'brake',
	'tire',
	'interior',
	'lining',
	'chrome',
	'lens',
	'bezel',
	'badge',
	'trim',
	'inner',
	'opening',
	'edge'
] as const;
type Kind = (typeof kinds)[number] | 'glassRear' | 'lensRed' | 'lightFront' | 'lightRear';

/**
 * A part's material comes from its name: `glass-rear-door-rl`, `rim-winter-fl`. An unknown one is trim, so nothing is
 * ever missing.
 */
function kindOf(mesh: Mesh): Kind {
	const name = mesh.name;
	if (name.includes('glass-rear')) return 'glassRear';
	if (name.includes('lens-red')) return 'lensRed';
	if (name.includes('lights-front')) return 'lightFront';
	if (name.includes('lights-rear')) return 'lightRear';
	if (name.startsWith('interior-door')) return 'lining';
	const words = name.split(/[-_]/);
	return kinds.find((kind) => words[0] === kind) ?? 'trim';
}

interface Skin {
	mesh: Mesh;
	painted: Material;
	paintedOrder: number;
	/** Missing: not in the glass car. */
	glass?: Material;
	glassOrder: number;
	depth?: Mesh;
}

/** After the hybrid system's own parts and flows (`hybrid.ts`). */
const glassOrder = { seats: 4, depth: 7, skin: 8 };

function createGlass() {
	return {
		shell: glass('#b4c8d8', 0.045, 0.95, 1.9),
		pane: glass('#a9c4d8', 0.03, 0.4, 2),
		lamp: glass('#e8f1f7', 0.12, 0.5, 1.5),
		redLamp: glass('#e0323c', 0.16, 0.5, 1.5),
		seats: glass('#8295a4', 0.02, 0.16, 2),
		tire: new MeshStandardMaterial({ color: '#1a1d20', roughness: 0.9 }),
		rim: new MeshStandardMaterial({ color: '#8b9298', metalness: 0.5, roughness: 0.4 }),
		// Transparent only to be drawn after the flows.
		depth: new MeshBasicMaterial({ colorWrite: false, transparent: true })
	};
}

const glassKinds: Partial<Record<Kind, keyof ReturnType<typeof createGlass>>> = {
	body: 'shell',
	glass: 'pane',
	glassRear: 'pane',
	lens: 'lamp',
	lightFront: 'lamp',
	lensRed: 'redLamp',
	lightRear: 'redLamp',
	interior: 'seats',
	lining: 'seats',
	tire: 'tire',
	rim: 'rim',
	alloy: 'rim',
	brake: 'rim'
};

function skinOf(mesh: Mesh, kind: Kind, materials: ReturnType<typeof createGlass>): Skin {
	// Not the doors' lining, nor the third row, which is folded away.
	const name = /^interior-(door|(seat|back|headrest)-3)/.test(mesh.name)
		? undefined
		: glassKinds[kind];
	return {
		mesh,
		painted: mesh.material as Material,
		paintedOrder: mesh.renderOrder,
		glass: name && materials[name],
		glassOrder:
			name === 'tire' || name === 'rim' ? 0 : name === 'seats' ? glassOrder.seats : glassOrder.skin
	};
}

/** Swaps the material, not `visible`: a hidden door would take its glass with it. */
function wear(skin: Skin, glassy: boolean) {
	skin.mesh.material = glassy ? (skin.glass ?? nothing) : skin.painted;
	skin.mesh.renderOrder = glassy ? skin.glassOrder : skin.paintedOrder;
	if (skin.depth) skin.depth.visible = glassy;
}
const nothing = new MeshBasicMaterial({ visible: false });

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
		trim: new MeshStandardMaterial({ color: darkness, roughness: 0.7 }),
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
		inner: new MeshStandardMaterial({ color: darkness, roughness: 1 }),
		opening: new MeshStandardMaterial({ color: darkness, roughness: 1 }),
		interior: new MeshStandardMaterial({ color: '#4b4843', roughness: 1 }),
		// Cut glass is bright along its edge.
		edge: new MeshStandardMaterial({
			color: '#a9c0bd',
			roughness: 0.3,
			emissive: '#8fb0ac',
			emissiveIntensity: 0.35
		}),
		// The cabin's walls and roof: like the seats, but they go when the roof does.
		lining: new MeshStandardMaterial({ color: '#4b4843', roughness: 1 }),
		// Unlit lamps. `lamps.ts` lays the light over them.
		lightFront: new MeshStandardMaterial({ color: '#62696e', roughness: 0.3 }),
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
	const own = pool.mesh.material.color.clone();
	const paint = (color?: string) => {
		if (color) pool.mesh.material.color.set(color);
		else pool.mesh.material.color.copy(own);
	};
	return { paint, meshes: [pool.mesh, shadow.mesh], owned: [...pool.owned, ...shadow.owned] };
}
