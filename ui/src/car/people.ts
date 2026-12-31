/** Who sits in the car, and their belts: one figure and one belt's path from the model, in every seat that needs them. */
import {
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	Group,
	Mesh,
	MeshStandardMaterial,
	Vector3,
	type Object3D
} from 'three';
import { seats, type LivingCar, type Seat, type SeatState } from '../logic/living';

export type SeatPlaces = Record<Seat, { at: [number, number, number]; size: number }>;
/** The middle of the hips, in meters, and the figure's size. The third row is a small one. */
export const places: SeatPlaces = {
	driver: { at: [0.374, 0.59, 0.13], size: 1 },
	passenger: { at: [-0.374, 0.59, 0.13], size: 1 },
	'2l': { at: [0.435, 0.65, -0.885], size: 0.94 },
	'2c': { at: [0, 0.645, -0.885], size: 0.9 },
	'2r': { at: [-0.435, 0.65, -0.885], size: 0.94 },
	'3l': { at: [0.255, 0.68, -1.53], size: 0.82 },
	'3r': { at: [-0.255, 0.68, -1.53], size: 0.82 }
};

const halfWidth = 0.021;
/** As `--warn` in `app.css`. */
const coral = '#ff8a70';

/** A strap along a line of `[x, y, z, nx, ny, nz]` places, drawn between hanging loose (0) and worn (1). */
function createStrap(loose: number[][], worn: number[][]) {
	const count = worn.length;
	const positions = new BufferAttribute(new Float32Array(count * 6), 3);
	const normals = new BufferAttribute(new Float32Array(count * 6), 3);
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', positions);
	geometry.setAttribute('normal', normals);
	geometry.setIndex(
		Array.from({ length: count - 1 }, (_, k) => k * 2).flatMap((at) => [
			at,
			at + 1,
			at + 3,
			at,
			at + 3,
			at + 2
		])
	);
	const [spot, normal, before, after, across] = Array.from({ length: 5 }, () => new Vector3());
	const place = (into: Vector3, k: number, t: number, from = 0) =>
		into.set(
			...([0, 1, 2].map((axis) => loose[k][from + axis] * (1 - t) + worn[k][from + axis] * t) as [
				number,
				number,
				number
			])
		);
	return {
		geometry,
		draw(t: number) {
			for (let k = 0; k < count; k++) {
				place(spot, k, t);
				place(normal, k, t, 3).normalize();
				// On its way it bows out in front of the body, or it would cut through it.
				spot.z += Math.sin(Math.PI * t) * 0.13 * Math.sin((Math.PI * k) / (count - 1));
				place(before, Math.max(0, k - 1), t);
				place(after, Math.min(count - 1, k + 1), t);
				across.subVectors(after, before).cross(normal).setLength(halfWidth);
				positions.setXYZ(k * 2, spot.x + across.x, spot.y + across.y, spot.z + across.z);
				positions.setXYZ(k * 2 + 1, spot.x - across.x, spot.y - across.y, spot.z - across.z);
				normals.setXYZ(k * 2, normal.x, normal.y, normal.z);
				normals.setXYZ(k * 2 + 1, normal.x, normal.y, normal.z);
			}
			positions.needsUpdate = normals.needsUpdate = true;
		}
	};
}

export type People = ReturnType<typeof createPeople>;

/** `figure` is the model's `person`, which stays out of the car itself. */
export function createPeople(figure: Mesh, seatPlaces = places) {
	const owned: { dispose(): void }[] = [];
	const own = <T extends { dispose(): void }>(item: T): T => (owned.push(item), item);
	const { worn, loose } = figure.userData as { worn: number[][]; loose: number[][] };
	const skin = own(new MeshStandardMaterial({ color: '#46525d', roughness: 0.62 }));
	const strap = (color: string, glow: number) =>
		own(
			new MeshStandardMaterial({
				color,
				roughness: 0.6,
				emissive: color,
				emissiveIntensity: glow,
				side: DoubleSide
			})
		);
	const fine = strap('#eef3f6', 0.22);
	const missing = strap(coral, 0.7);
	figure.removeFromParent();
	figure.material = skin;

	const group = new Group();
	const made = new Map<Seat, { place: Group; belt: Mesh; strap: ReturnType<typeof createStrap> }>();
	const sit = (seat: Seat) => {
		const { at, size } = seatPlaces[seat];
		const place: Object3D & Group = new Group();
		place.position.set(...at);
		place.scale.setScalar(size);
		const own_ = createStrap(loose, worn);
		const belt = new Mesh(own(own_.geometry), fine);
		// It changes its shape, so its box would be wrong.
		belt.frustumCulled = false;
		// The belt comes from the door's side.
		belt.scale.x = at[0] < 0 ? -1 : 1;
		place.add(figure.clone(), belt);
		group.add(place);
		return { place, belt, strap: own_ };
	};
	return {
		group,
		/** `nagging` says how far a missing belt is drawn over its person right now. */
		set(state: LivingCar['seats'], nagging: number) {
			for (const { seat } of seats) {
				const now: SeatState | undefined = state[seat];
				if (!now?.person) {
					const old = made.get(seat);
					if (old) old.place.visible = false;
					continue;
				}
				const one = made.get(seat) ?? sit(seat);
				made.set(seat, one);
				one.place.visible = true;
				one.belt.visible = now.belt !== 'unknown';
				one.belt.material = now.belt === 'on' ? fine : missing;
				one.strap.draw(now.belt === 'on' ? 1 : now.nags ? nagging : 0);
			}
		},
		dispose() {
			for (const item of owned) item.dispose();
		}
	};
}
