/**
 * The road in Drive's road view: a dark surface that fades into the page, the lane lines the car sees, and a plain gray
 * car ahead. Nothing scrolls and nothing warns: it's there to be glanced at.
 */
import {
	BufferAttribute,
	BufferGeometry,
	CircleGeometry,
	Color,
	CylinderGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	PlaneGeometry,
	ShaderMaterial
} from 'three';
import { noRoad, type Road } from '../logic/road';

/** Swedish lanes are about 3.5 m wide. */
const line = 1.75;
const reach = { from: -16, to: 96, half: 7 };
/** Our own front bumper, and half of the car ahead. */
const bumper = 2.33;
const halfLead = 2.15;

function createSurface() {
	const geometry = new PlaneGeometry(reach.half * 2, reach.to - reach.from);
	const material = new ShaderMaterial({
		transparent: true,
		depthWrite: false,
		uniforms: {
			shown: { value: 0 },
			// The lines, left and right, and how much a crossed one glows.
			seen: { value: [0, 0] },
			glow: { value: [0, 0] },
			asphalt: { value: new Color('#1b2127') },
			paint: { value: new Color('#aeb8c0') }
		},
		vertexShader: `
			varying vec2 at;
			void main() {
				vec4 p = modelMatrix * vec4(position, 1.);
				at = p.xz;
				gl_Position = projectionMatrix * viewMatrix * p;
			}`,
		fragmentShader: `
			uniform float shown, seen[2], glow[2];
			uniform vec3 asphalt, paint;
			varying vec2 at;
			void main() {
				float x = abs(at.x);
				float along = smoothstep(-15., -5., at.y) * (1. - smoothstep(22., 92., at.y));
				float surface = (1. - smoothstep(2.4, 6.6, x)) * along;
				int side = at.x > 0. ? 0 : 1;
				float off = abs(x - ${line});
				// Far away a line is thinner than a pixel: then it gets paler, or it'd flicker.
				float pixel = fwidth(at.x);
				float width = max(.065, pixel * .7);
				float cover = (1. - smoothstep(width - pixel * .5, width + pixel * .5, off)) * min(1., .065 / width + .25);
				float bright = max(seen[side] * .5, glow[side]);
				float mark = cover * bright * smoothstep(-13., -5., at.y) * (1. - smoothstep(30., 85., at.y));
				float shine = exp(-off * off * 9.) * glow[side] * .3 * along;
				vec3 color = mix(asphalt, mix(paint, vec3(1.), glow[side]), clamp(mark + shine, 0., 1.));
				gl_FragColor = vec4(color, max(surface * .92, mark + shine) * shown);
				#include <colorspace_fragment>
			}`
	});
	const mesh = new Mesh(geometry, material);
	mesh.rotation.x = -Math.PI / 2;
	mesh.position.set(0, 0.0005, (reach.from + reach.to) / 2);
	// Under the light and the shadow of our own car.
	mesh.renderOrder = -12;
	return mesh;
}

type Section = [z: number, half: number, low: number, high: number];
/** A smooth body through rounded sections, from the rear to the front. */
function loft(sections: Section[], squareness: number): BufferGeometry {
	const around = 28;
	const positions: number[] = [];
	const round = (value: number) => Math.sign(value) * Math.abs(value) ** (2 / squareness);
	for (const [z, half, low, high] of sections)
		for (let k = 0; k < around; k++) {
			const angle = (k / around) * Math.PI * 2;
			const [x, y] = [round(Math.cos(angle)), round(Math.sin(angle))];
			positions.push(x * half, (low + high) / 2 + (y * (high - low)) / 2, z);
		}
	const indices: number[] = [];
	for (let s = 0; s < sections.length - 1; s++)
		for (let k = 0; k < around; k++) {
			const [a, b] = [s * around + k, s * around + ((k + 1) % around)];
			indices.push(a, b, a + around, b, b + around, a + around);
		}
	for (const [s, front] of [
		[0, false],
		[sections.length - 1, true]
	] as const) {
		const middle = positions.length / 3;
		const [z, , low, high] = sections[s];
		positions.push(0, (low + high) / 2, z);
		for (let k = 0; k < around; k++) {
			const [a, b] = [s * around + k, s * around + ((k + 1) % around)];
			indices.push(...(front ? [middle, a, b] : [middle, b, a]));
		}
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	return geometry;
}

/** Some car, of no make: everyone's idea of the back of one. */
function createLead() {
	const group = new Group();
	const look = (color: string, roughness: number) =>
		new MeshStandardMaterial({ color, roughness, metalness: 0.1, transparent: true });
	const paint = look('#6b747c', 0.55);
	const glass = look('#272d33', 0.3);
	const rubber = look('#0f1113', 0.9);
	const body = loft(
		[
			[-2.16, 0.7, 0.34, 0.8],
			[-2.08, 0.83, 0.24, 0.95],
			[-1.75, 0.9, 0.18, 1.0],
			[0, 0.91, 0.17, 0.98],
			[1.3, 0.89, 0.18, 0.92],
			[1.95, 0.8, 0.24, 0.78],
			[2.15, 0.62, 0.34, 0.64]
		],
		4.4
	);
	const cabin = loft(
		[
			[-2.0, 0.7, 0.72, 0.99],
			[-1.62, 0.72, 0.7, 1.36],
			[-1.2, 0.72, 0.7, 1.47],
			[0.1, 0.71, 0.7, 1.49],
			[0.7, 0.68, 0.7, 1.28],
			[1.3, 0.62, 0.7, 0.95]
		],
		3.4
	);
	// The rear window lies on the cabin's slope, narrower at the top.
	const pane = new PlaneGeometry(1, 1);
	const corners = pane.getAttribute('position');
	for (let k = 0; k < corners.count; k++) {
		const top = corners.getY(k) > 0;
		const right = Math.sign(corners.getX(k));
		corners.setXYZ(k, -right * (top ? 0.47 : 0.57), top ? 1.33 : 1.04, top ? -1.69 : -1.99);
	}
	pane.computeVertexNormals();
	const wheel = new CylinderGeometry(0.31, 0.31, 0.2, 24).rotateZ(Math.PI / 2);
	const ground = new CircleGeometry(1, 40).rotateX(-Math.PI / 2);
	const dark = new MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false });
	const shade = new Mesh(ground, dark);
	shade.scale.set(1.15, 1, 2.45);
	shade.position.y = 0.003;
	shade.renderOrder = -11;
	group.add(new Mesh(body, paint), new Mesh(cabin, paint), new Mesh(pane, glass), shade);
	for (const x of [-0.74, 0.74])
		for (const z of [-1.35, 1.35]) {
			const one = new Mesh(wheel, rubber);
			one.position.set(x, 0.31, z);
			group.add(one);
		}
	const materials = [paint, glass, rubber];
	return {
		group,
		fade(opacity: number) {
			group.visible = opacity > 0;
			for (const material of materials) material.opacity = opacity;
			dark.opacity = opacity * 0.45;
		},
		owned: [body, cabin, pane, wheel, ground, dark, ...materials]
	};
}

/** Eases toward a goal, and lands on it once nobody could see the rest. */
function glide(from: number, to: number, elapsedMs: number, slowness: number, close: number) {
	const next = to + (from - to) * Math.exp(-elapsedMs / slowness);
	return Math.abs(next - to) < close ? to : next;
}

export function createRoad() {
	const surface = createSurface();
	const lead = createLead();
	const group = new Group();
	group.add(surface, lead.group);
	group.visible = false;
	lead.fade(0);

	let road: Road = noRoad;
	/** How much of the road view there is. */
	let shown = 0;
	const seen = [0, 0];
	const glow = [0, 0];
	/** The car ahead, in meters from our bumper, and how solid it is. */
	let ahead = 0;
	let solid = 0;
	/** Reduced motion: a crossed line is bright for as long as it's crossed, with no pulse. */
	let calm = false;

	const crossed = (side: number) => road.departure === (side ? 'right' : 'left');
	return {
		group,
		set(next: Road, still: boolean) {
			for (const side of [0, 1]) {
				const before = crossed(side);
				const now = next.departure === (side ? 'right' : 'left');
				if (now && !before && !still) glow[side] = 1;
			}
			// One that shows up starts where it is: it didn't drive there from the last one's place.
			if (next.lead !== undefined && (road.lead === undefined || solid === 0)) ahead = next.lead;
			road = next;
			calm = still;
		},
		/** `goal` is 1 on the road view. Says whether anything still moves. */
		step(goal: number, elapsedMs: number): boolean {
			let moving = false;
			const to = (from: number, wanted: number, slowness: number, close = 0.01) => {
				const next = calm ? wanted : glide(from, wanted, elapsedMs, slowness, close);
				if (next !== wanted) moving = true;
				return next;
			};
			shown = to(shown, goal, 420);
			if (shown === 0 && goal === 0) {
				// Nothing of it is in sight, so nothing has to finish.
				group.visible = false;
				seen[0] = seen[1] = glow[0] = glow[1] = solid = 0;
				return false;
			}
			group.visible = true;
			[road.left, road.right].forEach((sees, side) => {
				seen[side] = to(seen[side], sees ? 1 : 0, 260);
				glow[side] = to(glow[side], calm && crossed(side) ? 1 : 0, 520);
			});
			if (road.lead !== undefined) {
				// A step of a pixel or less isn't worth a frame, and far away a pixel is a lot of road.
				ahead = to(ahead, road.lead, 420, 0.03 + road.lead * 0.006);
			}
			// Toward the end of its reach it's faint already, so it doesn't pop.
			const wanted =
				road.lead === undefined ? 0 : Math.min(1, Math.max(0.15, (86 - road.lead) / 18));
			solid = to(solid, wanted, 260, 0.02);

			const { uniforms } = surface.material;
			uniforms.shown.value = shown;
			uniforms.seen.value = seen;
			uniforms.glow.value = glow;
			lead.fade(solid * shown);
			lead.group.position.z = bumper + ahead + halfLead;
			return moving;
		},
		dispose() {
			for (const item of [surface.geometry, surface.material, ...lead.owned]) item.dispose();
		}
	};
}
