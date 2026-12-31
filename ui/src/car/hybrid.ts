/**
 * The hybrid system inside the glass car: its parts, made in code, and the energy between them. Places come from David's
 * photos and Toyota's rescue guide (docs/research/hybrid-view.md); the sizes are by eye. Meters, front toward `+z`, the
 * car's left `+x`.
 */
import {
	BoxGeometry,
	CatmullRomCurve3,
	Color,
	CustomBlending,
	CylinderGeometry,
	DoubleSide,
	FrontSide,
	Group,
	MaxEquation,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	NormalBlending,
	OneFactor,
	ShaderMaterial,
	TorusGeometry,
	TubeGeometry,
	Vector3,
	type BufferGeometry,
	type Material
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fullKw } from '../logic/power';
import type { Paint, Part, Path, Picture } from '../logic/energy';
import { ease } from './camera';

/** As `--fuel`, `--use`, and `--charge` in `app.css`. */
export const colors = { fuel: '#ffb547', out: '#6fb0ff', in: '#4fd1a1' };
export const colorsOf = (paint: Paint): [string, string] =>
	paint === 'both' ? [colors.fuel, colors.out] : [colors[paint], colors[paint]];

export interface EnergyPicture extends Picture {
	/** The battery's power, always positive: more of it flows faster and brighter. */
	kw: number;
	/** 0 to 1. Unknown leaves the battery unlit. */
	charge?: number;
	/** 0 to 1. Unknown leaves the tank empty glass. */
	fuel?: number;
}

/** What the names point at. */
export const anchors: Record<Exclude<Part, 'wheels'>, { text: string; at: Vector3 }> = {
	engine: { text: 'Engine', at: new Vector3(-0.42, 0.85, 1.4) },
	inverter: { text: 'Inverter', at: new Vector3(0.5, 0.89, 1.5) },
	motor: { text: 'Motor', at: new Vector3(0.62, 0.5, 1.68) },
	generator: { text: 'Generator', at: new Vector3(0.1, 0.42, 1.7) },
	battery: { text: 'Battery', at: new Vector3(0.05, 0.5, 0.1) },
	tank: { text: 'Fuel', at: new Vector3(-0.3, 0.42, -0.7) }
};

/** Draw order in the glass car: opaque things first, then flows, the skin's depth, and the skin (`scene.ts`). */
const order = { tank: 3, ghost: 5, flow: 6, ring: 9 };

/** Glass that's brightest where it turns away. */
export function glass(color: string, base: number, edge: number, power: number) {
	return new ShaderMaterial({
		transparent: true,
		depthWrite: false,
		blending: NormalBlending,
		uniforms: {
			color: { value: new Color(color) },
			base: { value: base },
			edge: { value: edge },
			power: { value: power }
		},
		vertexShader: `
			varying vec3 n, v;
			varying float up;
			void main() {
				vec4 p = modelViewMatrix * vec4(position, 1.);
				n = normalMatrix * normal;
				v = -p.xyz;
				up = (modelMatrix * vec4(position, 1.)).y;
				gl_Position = projectionMatrix * p;
			}`,
		fragmentShader: `
			uniform vec3 color;
			uniform float base, edge, power;
			varying vec3 n, v;
			varying float up;
			void main() {
				float f = pow(1. - abs(dot(normalize(n), normalize(v))), power);
				float top = .75 + .25 * smoothstep(.2, 1.4, up);
				gl_FragColor = vec4(color * (.55 + .6 * f), (base + edge * f) * top);
				#include <colorspace_fragment>
			}`
	});
}

interface FlowUniforms {
	a: { value: Color };
	b: { value: Color };
	phase: { value: number };
	length: { value: number };
	strength: { value: number };
	back: { value: number };
}

/**
 * Comets along a tube. The halo takes the brighter of itself and what's behind, since adding light turned amber and
 * green white where they cross. A ghost shows faintly through the parts in front of it.
 */
function flowMaterial(uniforms: FlowUniforms, halo: boolean, ghost: boolean) {
	return new ShaderMaterial({
		transparent: true,
		depthWrite: false,
		depthTest: !ghost,
		side: halo ? FrontSide : DoubleSide,
		...(halo && {
			blending: CustomBlending,
			blendEquation: MaxEquation,
			blendSrc: OneFactor,
			blendDst: OneFactor,
			blendEquationAlpha: MaxEquation
		}),
		defines: halo ? { HALO: '' } : {},
		uniforms: { ...uniforms, k: { value: ghost ? 0.8 : 1 } },
		vertexShader: `
			varying float along;
			varying vec3 n, v;
			uniform float back;
			void main() {
				along = mix(uv.x, 1. - uv.x, back);
				vec4 p = modelViewMatrix * vec4(position, 1.);
				n = normalMatrix * normal;
				v = -p.xyz;
				gl_Position = projectionMatrix * p;
			}`,
		fragmentShader: `
			uniform vec3 a, b;
			uniform float phase, length, strength, k;
			varying float along;
			varying vec3 n, v;
			void main() {
				float facing = abs(dot(normalize(n), normalize(v)));
				float s = along * length / .3 - phase;
				#ifndef HALO
					s -= .22 * facing;
				#endif
				// 1 at the head, fading toward the tail.
				float c = fract(s);
				float comet = pow(c, 2.2) * smoothstep(1., .93, c);
				vec3 color = mod(floor(s), 2.) < 1. ? a : b;
				float ends = smoothstep(0., .03, along) * smoothstep(1., .97, along) * k * strength;
				#ifdef HALO
					gl_FragColor = vec4(color * (.16 + .55 * comet) * pow(facing, 2.6) * ends, 1.);
				#else
					float light = .3 + 1.1 * comet;
					color = mix(color, vec3(1.), .62 * pow(comet, 3.));
					gl_FragColor = vec4(color * min(1., .5 + light * .6), min(1., .35 + light) * ends);
				#endif
				#include <colorspace_fragment>
				#ifdef HALO
					gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
				#endif
			}`
	});
}

export type Points = [number, number, number][];
export type Paths = Record<Path, { points: Points; hidden?: boolean }[]>;
/** `hidden` ones never show through what's in front. */
const paths: Paths = {
	'tank-engine': [
		{
			hidden: true,
			points: [
				[-0.12, 0.3, -0.5],
				[-0.16, 0.22, -0.1],
				[-0.17, 0.21, 0.5],
				[-0.2, 0.28, 0.98],
				[-0.26, 0.5, 1.18],
				[-0.26, 0.6, 1.36]
			]
		}
	],
	'engine-gears': [
		{
			points: [
				[-0.3, 0.5, 1.56],
				[0, 0.5, 1.57],
				[0.36, 0.5, 1.57]
			]
		}
	],
	'engine-generator': [
		{
			points: [
				[-0.34, 0.5, 1.56],
				[-0.1, 0.5, 1.57],
				[0.13, 0.5, 1.57]
			]
		}
	],
	'generator-inverter': [
		{
			points: [
				[0.13, 0.6, 1.64],
				[0.13, 0.74, 1.72],
				[0.18, 0.85, 1.7],
				[0.29, 0.89, 1.6]
			]
		}
	],
	'inverter-battery': [
		{
			points: [
				[0.36, 0.83, 1.37],
				[0.32, 0.73, 1.2],
				[0.2, 0.53, 0.98],
				[0.07, 0.4, 0.7],
				[0, 0.42, 0.44]
			]
		}
	],
	'inverter-motor': [
		{
			points: [
				[0.5, 0.8, 1.72],
				[0.57, 0.74, 1.76],
				[0.57, 0.62, 1.72],
				[0.55, 0.52, 1.6]
			]
		}
	],
	'gears-wheels': [
		{
			points: [
				[0.36, 0.48, 1.55],
				[0.35, 0.36, 1.46],
				[0.45, 0.34, 1.43],
				[0.74, 0.34, 1.42]
			]
		},
		{
			hidden: true,
			points: [
				[0.36, 0.48, 1.55],
				[0.33, 0.36, 1.46],
				[0.2, 0.34, 1.43],
				[-0.74, 0.34, 1.42]
			]
		}
	]
};

interface FlowTubes {
	group: Group;
	uniforms: FlowUniforms;
	/** Fades in and out. */
	goal: number;
	electric: boolean;
}

export type Hybrid = ReturnType<typeof createHybrid>;

/** The energy between the parts, along these ways. */
export function createFlows(paths: Paths) {
	const group = new Group();
	const owned: { dispose(): void }[] = [];
	const own = <T extends { dispose(): void }>(item: T): T => (owned.push(item), item);
	const flows = new Map<Path, FlowTubes>();
	for (const [name, tubes] of Object.entries(paths) as [Path, Paths[Path]][]) {
		const uniforms: FlowUniforms = {
			a: { value: new Color() },
			b: { value: new Color() },
			phase: { value: 0 },
			length: { value: 1 },
			strength: { value: 0 },
			back: { value: 0 }
		};
		const flow: FlowTubes = { group: new Group(), uniforms, goal: 0, electric: false };
		flow.group.visible = false;
		for (const { points, hidden } of tubes) {
			const curve = new CatmullRomCurve3(
				points.map((point) => new Vector3(...point)),
				false,
				'centripetal'
			);
			const own_ = { ...uniforms, length: { value: curve.getLength() } };
			const core = own(new TubeGeometry(curve, 64, 0.022, 10));
			const halo = own(new TubeGeometry(curve, 64, 0.075, 12));
			for (const ghost of hidden ? [false] : [true, false])
				for (const [geometry, isHalo] of [
					[halo, true],
					[core, false]
				] as const) {
					const tube = new Mesh(geometry, own(flowMaterial(own_, isHalo, ghost)));
					tube.renderOrder = ghost ? order.ghost : order.flow;
					flow.group.add(tube);
				}
		}
		group.add(flow.group);
		flows.set(name, flow);
	}

	let kw = 0;
	/** 0.35 at a trickle, 1 at full power. */
	const push = () => 0.35 + 0.65 * Math.min(1, kw / fullKw);

	return {
		group,
		set(picture: EnergyPicture, jump: boolean) {
			kw = picture.kw;
			for (const [name, flow] of flows) {
				const wanted = picture.flows[name];
				flow.electric = wanted !== undefined && wanted.paint !== 'fuel';
				flow.goal = wanted ? (flow.electric ? 0.75 + 0.35 * push() : 1) : 0;
				if (wanted) {
					const [a, b] = colorsOf(wanted.paint);
					flow.uniforms.a.value.set(a);
					flow.uniforms.b.value.set(b);
					flow.uniforms.back.value = wanted.back ? 1 : 0;
				}
				if (jump) flow.uniforms.strength.value = flow.goal;
				flow.group.visible = flow.uniforms.strength.value > 0 || flow.goal > 0;
			}
		},
		/** One frame further. True while a flow is still fading. */
		step(elapsed: number): boolean {
			let fading = false;
			for (const { uniforms, goal, electric, group } of flows.values()) {
				if (!group.visible) continue;
				const value = ease(uniforms.strength.value, goal, elapsed);
				if (value !== goal) fading = true;
				uniforms.strength.value = value;
				group.visible = value > 0;
				// Nothing measures the fuel, so it has one speed.
				uniforms.phase.value += (elapsed / 1000) * (electric ? 0.5 + 2.2 * push() : 1.3);
			}
			return fading;
		},
		/** Whether anything moves in the picture. */
		flowing: () => [...flows.values()].some(({ goal }) => goal > 0),
		dispose() {
			for (const item of owned) item.dispose();
		}
	};
}

export function createHybrid() {
	const flows = createFlows(paths);
	const { group } = flows;
	const owned: { dispose(): void }[] = [flows];
	const own = <T extends { dispose(): void }>(item: T): T => (owned.push(item), item);
	const mesh = (geometry: BufferGeometry, material: Material, parent = group) => {
		const made = new Mesh(own(geometry), material);
		parent.add(made);
		return made;
	};
	const parts = createParts(mesh, own);
	return {
		...flows,
		set(picture: EnergyPicture, jump: boolean) {
			flows.set(picture, jump);
			parts.light(picture);
		},
		dispose() {
			for (const item of owned) item.dispose();
		}
	};
}

type MakeMesh = (geometry: BufferGeometry, material: Material, parent?: Group) => Mesh;

function createParts(mesh: MakeMesh, own: <T extends { dispose(): void }>(item: T) => T) {
	interface Metal {
		material: MeshStandardMaterial;
		base: Color;
		/** How much of the light's color it takes. Only few parts do: tinting everything looks muddy. */
		glow: number;
	}
	type Named = Exclude<Part, 'wheels'> | 'gears';
	const metals = new Map<Named, Metal[]>();
	const metal = (
		name: Named,
		color: string,
		roughness: number,
		metalness: number,
		glow = 0.1
	): MeshStandardMaterial => {
		const material = own(new MeshStandardMaterial({ color, roughness, metalness }));
		metals.set(name, [
			...(metals.get(name) ?? []),
			{ material, base: material.color.clone(), glow }
		]);
		return material;
	};
	type Triple = [number, number, number];
	const put = (geometry: BufferGeometry, material: Material, at?: Triple, leanX = 0) => {
		const made = mesh(geometry, material);
		if (at) made.position.set(...at);
		made.rotation.x = leanX;
		return made;
	};
	const box = (x: number, y: number, z: number, r = 0.02) =>
		new RoundedBoxGeometry(x, y, z, 3, Math.min(r, x / 2.01, y / 2.01, z / 2.01));
	/** Lying along x. */
	const drum = (r: number, length: number, r2 = r) =>
		new CylinderGeometry(r2, r, length, 40).rotateZ(-Math.PI / 2);
	const merged = (geometries: BufferGeometry[]) => {
		const whole = mergeGeometries(geometries);
		for (const geometry of geometries) geometry.dispose();
		return whole;
	};
	const times = <T>(count: number, make: (i: number) => T) =>
		Array.from({ length: count }, (_, i) => make(i));

	// The engine: block, head, pan, the ribbed silver cover, intake, and pulleys.
	{
		const block = metal('engine', '#8f979e', 0.5, 0.45, 0.05);
		const dark = metal('engine', '#2f353a', 0.6, 0.3, 0.012);
		const cover = metal('engine', '#c4cbd1', 0.36, 0.5, 0.5);
		put(box(0.5, 0.26, 0.27, 0.03), block, [-0.29, 0.5, 1.5]);
		put(box(0.52, 0.16, 0.25, 0.03), dark, [-0.29, 0.7, 1.47], -0.12);
		const pan = new CylinderGeometry(0.2, 0.13, 0.13, 4, 1);
		put(pan.rotateY(Math.PI / 4).scale(1.55, 1, 0.85), dark, [-0.29, 0.31, 1.5]);
		put(box(0.54, 0.05, 0.27, 0.025), cover, [-0.29, 0.81, 1.45], -0.12);
		const ribs = times(17, (i) =>
			box(0.012, 0.022, 0.25, 0.006).translate(-0.245 + i * 0.0305, 0, 0)
		);
		put(merged(ribs), cover, [-0.29, 0.838, 1.447], -0.12);
		const bend = new CatmullRomCurve3([
			new Vector3(0, 0.7, 1.58),
			new Vector3(0, 0.72, 1.68),
			new Vector3(0, 0.62, 1.73),
			new Vector3(0, 0.5, 1.7)
		]);
		const pipes = times(4, (i) =>
			new TubeGeometry(bend, 16, 0.027, 12).translate(-0.47 + i * 0.12, 0, 0)
		);
		put(merged(pipes), dark);
		put(drum(0.085, 0.03), dark, [-0.57, 0.46, 1.52]);
		put(drum(0.05, 0.03), dark, [-0.57, 0.63, 1.58]);
		put(drum(0.04, 0.03), dark, [-0.57, 0.62, 1.42]);
	}

	// Generator and motor: a finned drum with copper windings at both ends.
	const machine = (name: 'generator' | 'motor', x: number, r: number, length: number) => {
		const body = metal(name, '#969ea5', 0.42, 0.5);
		const copper = metal(name, '#b8713f', 0.35, 0.6);
		put(drum(r, length * 0.62), body, [x, 0.5, 1.57]);
		const fins = times(26, (i) =>
			new BoxGeometry(length * 0.6, 0.016, 0.008)
				.translate(0, r + 0.006, 0)
				.rotateX((i / 26) * Math.PI * 2)
		);
		put(merged(fins), body, [x, 0.5, 1.57]);
		for (const side of [-1, 1]) {
			const turns = times(20, (i) =>
				new TorusGeometry(0.02, 0.011, 6, 10)
					.rotateY(Math.PI / 2 + 0.6)
					.translate(0, r * 0.83, 0)
					.rotateX((i / 20) * Math.PI * 2)
			);
			put(merged(turns), copper, [x + side * length * 0.35, 0.5, 1.57]);
			put(drum(r * 0.5, length * 0.2), body, [x + side * length * 0.34, 0.5, 1.57]);
		}
	};
	machine('generator', 0.13, 0.135, 0.19);
	machine('motor', 0.53, 0.145, 0.22);

	{
		const gears = metal('gears', '#5d656c', 0.5, 0.45);
		put(drum(0.12, 0.1), gears, [0.32, 0.5, 1.57]);
		put(drum(0.105, 0.09), gears, [0.33, 0.35, 1.43]);
		put(box(0.09, 0.2, 0.16), gears, [0.325, 0.42, 1.5]);
		put(drum(0.016, 1.3), gears, [0, 0.34, 1.42]);
		for (const x of [-0.6, 0.45, 0.6]) put(drum(0.036, 0.07, 0.026), gears, [x, 0.34, 1.42]);
	}

	// The inverter: a flat case with a bolted lid, and three orange plugs at the back.
	{
		const body = metal('inverter', '#a4acb3', 0.42, 0.5);
		const lid = metal('inverter', '#343a40', 0.55, 0.3);
		const plug = metal('inverter', '#e8641e', 0.5, 0.05);
		put(box(0.42, 0.09, 0.3, 0.02), body, [0.38, 0.79, 1.55]);
		put(box(0.4, 0.045, 0.28, 0.018), lid, [0.38, 0.85, 1.55]);
		put(box(0.3, 0.03, 0.15, 0.014), lid, [0.4, 0.88, 1.59]);
		const bolts = [-0.19, -0.06, 0.07, 0.19].flatMap((x) =>
			[-0.128, 0.128].map((z) => new CylinderGeometry(0.009, 0.009, 0.012, 10).translate(x, 0, z))
		);
		put(merged(bolts), body, [0.38, 0.877, 1.55]);
		for (const x of [0.26, 0.36, 0.46]) put(box(0.07, 0.05, 0.07), plug, [x, 0.82, 1.38]);
	}

	// The battery between the front seats: slabs that light up to its charge.
	const tray = metal('battery', '#454c53', 0.5, 0.4, 0.12);
	put(box(0.3, 0.035, 0.86, 0.015), tray, [0, 0.3, 0]);
	for (const z of [-0.42, 0.42]) put(box(0.28, 0.2, 0.025, 0.012), tray, [0, 0.41, z]);
	const slab = box(0.25, 0.17, 0.044, 0.01);
	const cells = times(14, (i) => {
		const material = own(
			new MeshStandardMaterial({ color: '#4b535a', roughness: 0.4, metalness: 0.3 })
		);
		put(slab, material, [0, 0.41, -0.377 + i * 0.058]);
		return material;
	});

	// The tank under the second row, ahead of the rear axle: glass, filled to its level.
	const plastic = metal('tank', '#4a5158', 0.6, 0.15, 0.01);
	put(
		box(0.98, 0.22, 0.46, 0.08),
		own(glass('#c9d2d9', 0.1, 0.55, 1.6)),
		[0.02, 0.33, -0.74]
	).renderOrder = order.tank;
	put(new CylinderGeometry(0.075, 0.075, 0.03, 32), plastic, [-0.1, 0.45, -0.74]);
	const fill = put(
		box(0.94, 0.18, 0.42, 0.065),
		metal('tank', '#c98a35', 0.25, 0),
		[0.02, 0.33, -0.74]
	);
	for (const x of [-0.24, 0.3]) put(box(0.03, 0.232, 0.475, 0.012), plastic, [x, 0.33, -0.74]);
	const neck = new CatmullRomCurve3([
		new Vector3(0.4, 0.38, -0.8),
		new Vector3(0.58, 0.45, -0.95),
		new Vector3(0.7, 0.7, -1.15),
		new Vector3(0.8, 0.85, -1.2)
	]);
	put(new TubeGeometry(neck, 20, 0.022, 10), plastic);

	// A ring on each front wheel, in six pieces, so it can have two colors.
	const arc = Math.PI / 3;
	const ringMaterials = times(2, () =>
		own(
			new MeshBasicMaterial({
				transparent: true,
				toneMapped: false,
				opacity: 0.85,
				depthWrite: false
			})
		)
	);
	const rings = [0.865, -0.66].flatMap((x) =>
		ringMaterials.map((material, half) => {
			const pieces = times(3, (i) =>
				new TorusGeometry(0.262, 0.013, 10, 16, arc).rotateZ((i * 2 + half) * arc)
			);
			const ring = put(merged(pieces).rotateY(Math.PI / 2), material, [x, 0.34, 1.42]);
			ring.renderOrder = order.ring;
			return ring;
		})
	);

	function light({ lit, charge, fuel }: EnergyPicture) {
		for (const [name, list] of metals) {
			const paint = name === 'gears' ? undefined : lit[name];
			for (const { material, base, glow } of list) {
				material.emissive.set(paint ? colorsOf(paint)[0] : '#000000');
				material.emissiveIntensity = paint ? glow : 0;
				material.color.copy(base).multiplyScalar(paint || name === 'gears' ? 1 : 0.62);
			}
		}
		cells.forEach((cell, i) => {
			const full = charge !== undefined && (i + 0.5) / cells.length < charge;
			cell.emissive.set(!full ? '#000000' : lit.battery ? colorsOf(lit.battery)[0] : '#9fb2c0');
			cell.emissiveIntensity = lit.battery ? 0.85 : 0.22;
		});
		fill.visible = fuel !== undefined && fuel > 0.01;
		const level = Math.min(1, fuel ?? 0);
		fill.scale.y = Math.max(0.01, level);
		fill.position.y = 0.33 - 0.09 * (1 - level);
		for (const ring of rings) ring.visible = lit.wheels !== undefined;
		if (lit.wheels)
			colorsOf(lit.wheels).forEach((color, half) => ringMaterials[half].color.set(color));
	}
	return { light };
}
