/**
 * The car's lamps while they burn. Each is a patch from the model that lies on the real lamp, drawn as what's lit in
 * there: a projector, a bar of light, or a ribbed chamber. Around it goes a little haze, and one patch on the floor has
 * all the light that lands there. Unlit lamps aren't drawn at all, so the car stays as it was.
 */
import {
	AddEquation,
	Color,
	CustomBlending,
	Mesh,
	OneFactor,
	PlaneGeometry,
	ShaderMaterial,
	Vector3,
	ZeroFactor,
	type Object3D
} from 'three';
import type { LivingCar, Turn } from '../logic/living';

const shapes = { strip: 0, bar: 1, projector: 2, ribs: 3 };
const white = '#e6f0ff';
const red = '#ff1a1a';
const amber = '#ff8a10';

export interface Kind {
	color: string;
	/** The haze's size in meters, and how strong it is. */
	haze: [number, number];
	/** How many times wider than high the haze is. */
	wide?: number;
	/** How bright it burns, 0 to 1 and a bit. `blink` is the turn signals' own level. */
	level(lamps: LivingCar['lamps'], blink: number): number;
}
const on = (value: boolean | undefined, level = 1) => (value ? level : 0);
/** By the model's names, `lamp-<kind>-l`. */
export const kinds: Record<string, Kind> = {
	position: { color: white, haze: [0.17, 0.42], level: (l) => on(l.position, 0.95) },
	low: { color: white, haze: [0.3, 0.48], level: (l) => on(l.low, l.high ? 1.15 : 1) },
	high: { color: white, haze: [0.36, 0.3], level: (l) => on(l.high, 1.2) },
	'fog-front': { color: '#fff0d2', haze: [0.2, 0.42], level: (l) => on(l.fogFront) },
	'turn-front': { color: amber, haze: [0.2, 0.5], level: (_, blink) => blink },
	'turn-mirror': { color: amber, haze: [0.1, 0.35], level: (_, blink) => blink },
	'turn-rear': { color: amber, haze: [0.2, 0.5], level: (_, blink) => blink },
	tail: { color: red, haze: [0.12, 0.2], level: (l) => (l.brake ? 1.2 : on(l.position, 0.55)) },
	brake: { color: red, haze: [0.24, 0.45], level: (l) => on(l.brake) },
	stop: { color: red, haze: [0.07, 0.4], wide: 4, level: (l) => on(l.brake, 1.1) },
	'fog-rear': { color: red, haze: [0.2, 0.5], level: (l) => on(l.fogRear, 1.15) },
	reverse: { color: '#f4f6ff', haze: [0.2, 0.5], level: (l) => on(l.reverse) }
};

const lampVertex = `
	varying vec2 at;
	void main() {
		at = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
	}`;
const lampFragment = `
	uniform vec3 color;
	uniform vec2 size;
	uniform float level;
	varying vec2 at;
	void main() {
		vec2 p = (at - .5) * size;
		float edge, light;
		#if SHAPE == 2
			float r = length(at - .5) * 2.;
			edge = 1. - smoothstep(1. - fwidth(r) * 1.5, 1., r);
			// The lens over the bulb, a dark step, and the bright ring around it.
			light = .5 + .75 * exp(-r * r * 3.2) - .34 * smoothstep(.64, .7, r) * (1. - smoothstep(.8, .86, r)) + .2 * smoothstep(.82, .9, r);
		#else
			float corner = min(size.x, size.y) * (SHAPE == 3 ? .22 : .42);
			vec2 q = abs(p) - size * .5 + corner;
			float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - corner;
			float soft = max(fwidth(d), .0012);
			edge = 1. - smoothstep(-soft, 0., d);
			float inside = clamp(-d / (min(size.x, size.y) * .5), 0., 1.);
			#if SHAPE == 0
				light = .62 + .42 * smoothstep(0., .8, inside);
			#elif SHAPE == 1
				light = .5 + .62 * smoothstep(.05, .9, inside);
			#else
				vec2 facet = abs(fract(p / .0085) - .5);
				float pattern = mix(smoothstep(.5, .28, max(facet.x, facet.y)), .72, clamp(fwidth(p.x) / .004, 0., 1.));
				vec2 b = (at - .5) * vec2(2.1, 2.3);
				light = (.42 + .7 * exp(-dot(b, b) * 1.5)) * (.62 + .45 * pattern);
			#endif
		#endif
		light *= level;
		// A strong light burns out toward white in the middle.
		vec3 lit = color * min(light * 1.15, 1.) + vec3(1., .82, .72) * smoothstep(.72, 1.45, light) * .85;
		gl_FragColor = vec4(min(lit, 1.), edge * min(1., level * 3.));
		#include <colorspace_fragment>
	}`;

const adding = {
	transparent: true,
	depthWrite: false,
	blending: CustomBlending,
	blendEquation: AddEquation,
	blendSrc: OneFactor,
	blendDst: OneFactor,
	// The page behind the canvas shows through as before.
	blendSrcAlpha: ZeroFactor,
	blendDstAlpha: OneFactor
} as const;

export function hazeMaterial({ color, haze: [size], wide = 1 }: Kind, facing: Vector3) {
	return new ShaderMaterial({
		...adding,
		uniforms: {
			color: { value: new Color(color) },
			size: { value: [size * wide, size] },
			facing: { value: facing },
			level: { value: 0 }
		},
		vertexShader: `
			uniform vec2 size;
			uniform vec3 facing;
			varying vec2 at;
			varying float seen;
			void main() {
				at = position.xy * 2.;
				vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.);
				// From behind or the side there's no haze, or it would shine through the car.
				seen = smoothstep(.12, .6, dot(normalize(normalMatrix * facing), normalize(-p.xyz)));
				// A bit nearer than the lamp, so the lamp's own surroundings don't cut it, but the hood hides it.
				p.xyz *= 1. - .16 / length(p.xyz);
				p.xy += position.xy * size * 2.;
				gl_Position = projectionMatrix * p;
			}`,
		fragmentShader: `
			uniform vec3 color;
			uniform float level;
			varying vec2 at;
			varying float seen;
			void main() {
				float r = length(at);
				float haze = (exp(-r * r * 9.) * .6 + exp(-r * 4.5) * .5) * smoothstep(1., .55, r);
				gl_FragColor = vec4(color * haze * level * seen, 0.);
			}`
	});
}

const floorLength = 24;
const floorWidth = 13;
function floorMaterial() {
	return new ShaderMaterial({
		...adding,
		uniforms: {
			low: { value: 0 },
			high: { value: 0 },
			position: { value: 0 },
			fog: { value: 0 },
			tail: { value: 0 },
			reverse: { value: 0 },
			left: { value: 0 },
			right: { value: 0 }
		},
		vertexShader: `
			varying vec2 at;
			void main() {
				vec4 p = modelMatrix * vec4(position, 1.);
				at = p.xz;
				gl_Position = projectionMatrix * viewMatrix * p;
			}`,
		fragmentShader: `
			uniform float low, high, position, fog, tail, reverse, left, right;
			varying vec2 at;
			float beam(float x, float d, float narrow, float open, float reach) {
				float w = narrow + max(d, 0.) * open;
				float across = exp(-x * x / (w * w));
				return across * smoothstep(.0, 1.1, d) * exp(-d / reach) * (narrow + .25) / (w + .25);
			}
			float pool(vec2 center, vec2 size) {
				vec2 q = (at - center) / size;
				return exp(-dot(q, q));
			}
			void main() {
				float x = abs(at.x);
				float d = at.y - 2.15;
				float two = 0.;
				vec3 light = vec3(0.);
				// Low ends in a soft line where it's cut off; high goes on, narrow and far.
				two = beam(at.x - .65, d, .5, .2, 5.) + beam(at.x + .65, d, .5, .2, 5.);
				light += vec3(.80, .88, 1.) * two * low * .62 * (1. - smoothstep(3.6, 5.6, d - .25 * abs(at.x)));
				two = beam(at.x - .7, d, .42, .085, 9.) + beam(at.x + .7, d, .42, .085, 9.);
				light += vec3(.84, .91, 1.) * two * high * .6;
				light += vec3(1., .93, .8) * beam(at.x, d, 1.25, .5, 1.3) * fog * .5;
				light += vec3(.8, .88, 1.) * pool(vec2(sign(at.x) * .76, 2.35), vec2(.35, .3)) * position * .12;
				light += vec3(1., .04, .03) * pool(vec2(sign(at.x) * .62, -2.75), vec2(.75, .6)) * tail * .26;
				light += vec3(.92, .95, 1.) * pool(vec2(-.55, -2.95), vec2(.8, .85)) * reverse * .4;
				vec3 amber = vec3(1., .42, .03) * .2;
				light += amber * (pool(vec2(.75, 2.5), vec2(.6, .5)) + pool(vec2(.8, -2.6), vec2(.6, .5))) * left;
				light += amber * (pool(vec2(-.75, 2.5), vec2(.6, .5)) + pool(vec2(-.8, -2.6), vec2(.6, .5))) * right;
				vec2 rim = vec2(${(floorWidth / 2).toFixed(1)}, ${(floorLength / 2).toFixed(1)});
				light *= smoothstep(rim.x, rim.x - 2., x) * smoothstep(rim.y, rim.y - 4., abs(at.y));
				gl_FragColor = vec4(light, 0.);
			}`
	});
}

const sideOf = (name: string) =>
	/-l(-|$)/.test(name) ? 'left' : /-r(-|$)/.test(name) ? 'right' : '';
export const blinks = (turn: Turn, side: string) =>
	turn === 'hazard' || (turn !== 'off' && turn === side);

/** One patch on the floor with all the light that lands there. */
export function createFloorLight() {
	const material = floorMaterial();
	const geometry = new PlaneGeometry(floorWidth, floorLength);
	const mesh = new Mesh(geometry, material);
	mesh.rotation.x = -Math.PI / 2;
	mesh.position.y = 0.004;
	mesh.renderOrder = -7;
	return {
		mesh,
		light({ lamps, turn }: Pick<LivingCar, 'lamps' | 'turn'>, blink: number, shown: boolean) {
			const levels = {
				low: on(lamps.low),
				high: on(lamps.high),
				position: on(lamps.position),
				fog: on(lamps.fogFront),
				tail: lamps.brake ? 1 : on(lamps.position, 0.3) + on(lamps.fogRear, 0.4),
				reverse: on(lamps.reverse),
				left: blinks(turn, 'left') ? blink : 0,
				right: blinks(turn, 'right') ? blink : 0
			};
			for (const [name, level] of Object.entries(levels)) material.uniforms[name].value = level;
			mesh.visible = shown && Object.values(levels).some((level) => level > 0);
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		}
	};
}

export type Lamps = ReturnType<typeof createLamps>;

/** Takes the `lamp-…` meshes of the model, which has to stand closed. */
export function createLamps(car: Object3D, meshes: Mesh[]) {
	const owned: { dispose(): void }[] = [];
	const own = <T extends { dispose(): void }>(item: T): T => (owned.push(item), item);
	const square = own(new PlaneGeometry(1, 1));
	const lit = meshes.flatMap((mesh) => {
		const name = mesh.name.replace(/^lamp-/, '');
		const kind = kinds[name.replace(/(-[lr])?(-\d)?$/, '')];
		const shape = shapes[mesh.userData.shape as keyof typeof shapes];
		if (!kind || shape === undefined) {
			mesh.visible = false;
			return [];
		}
		mesh.geometry.computeBoundingBox();
		const box = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
		const size = box.getSize(new Vector3());
		const material = own(
			new ShaderMaterial({
				transparent: true,
				depthWrite: false,
				defines: { SHAPE: shape },
				uniforms: {
					color: { value: new Color(kind.color) },
					size: { value: [size.x, size.y] },
					level: { value: 0 }
				},
				vertexShader: lampVertex,
				fragmentShader: lampFragment
			})
		);
		mesh.material = material;
		// Over the lens, which would dim it.
		mesh.renderOrder = 5;
		const center = box.getCenter(new Vector3());
		const side = sideOf(name);
		const facing = new Vector3(Math.sign(center.x) * (side ? 0.45 : 0), 0.1, Math.sign(center.z));
		if (name.startsWith('turn-mirror')) facing.set(Math.sign(center.x) * 0.5, 0, 1);
		const haze = new Mesh(square, own(hazeMaterial(kind, facing.normalize())));
		haze.renderOrder = 6;
		haze.frustumCulled = false;
		haze.position.copy(center);
		car.add(haze);
		mesh.parent!.attach(haze);
		return [{ mesh, material, haze, kind, side }];
	});

	const floor = own(createFloorLight());

	return {
		floor: floor.mesh,
		/** `blink` is where the turn signals are in their rhythm, 0 to 1. */
		set({ lamps, turn }: Pick<LivingCar, 'lamps' | 'turn'>, blink: number, shown: boolean) {
			for (const { mesh, material, haze, kind, side } of lit) {
				const level = shown ? kind.level(lamps, blinks(turn, side) ? blink : 0) : 0;
				mesh.visible = haze.visible = level > 0;
				material.uniforms.level.value = level;
				haze.material.uniforms.level.value = level * kind.haze[1];
			}
			floor.light({ lamps, turn }, blink, shown);
		},
		dispose() {
			for (const item of owned) item.dispose();
		}
	};
}
