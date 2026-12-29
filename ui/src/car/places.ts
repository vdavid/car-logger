/** Where wheels, doors, windows, and seats are in the picture, for the words the screens put there. */
import { Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { corners, seats } from '../logic/living';
import { middle } from './camera';
import type { Anchor } from './labels';
import { places as seatPlaces } from './people';

interface Spot {
	name: string;
	/** What it moves with. */
	on: Object3D;
	at: Vector3;
	/** Which way it faces on the closed car: an open far door faces the viewer too, but behind the car. Seats and wheels have none. */
	out?: Vector3;
}

/** `car` has to stand closed. Points are in the car's own meters. */
export function createPlaces(car: Object3D) {
	const spots: Spot[] = [];
	const add = (name: string, node: string, at: number[], out?: number[]) => {
		const on = car.getObjectByName(node) ?? car;
		const from = new Vector3().fromArray(at);
		on.worldToLocal(from);
		spots.push({ name, on, at: from, out: out && new Vector3().fromArray(out).normalize() });
	};
	for (const corner of corners) {
		const [front, side] = [corner[0] === 'f', corner[1] === 'l' ? 1 : -1];
		const door = `door-${corner}`;
		add(`wheel-${corner}`, '-', [0.86 * side, 0.32, front ? 1.416 : -1.372]);
		add(door, door, [0.86 * side, 0.72, front ? 0.36 : -0.66], [side, 0, 0]);
		add(`window-${corner}`, door, [0.65 * side, 1.25, front ? 0.22 : -0.68], [side, 0.2, 0]);
	}
	add('tailgate', 'tailgate', [0, 0.95, -2.2], [0, 0.1, -1]);
	add('hood', 'hood', [0, 0.95, 1.72], [0, 0.7, 0.7]);
	for (const { seat } of seats) {
		const [x, y, z] = seatPlaces[seat].at;
		// At the headrest, so words there leave the belt in sight.
		add(`seat-${seat}`, '-', [x, y + 0.72, z - 0.2]);
	}

	const [spot, center] = [new Vector3(), new Vector3()];
	/**
	 * With the roof off, that's the seats, and otherwise the rest: all four wheels, and of the others those that face the
	 * viewer, since words for the far side would point through the car.
	 */
	return (camera: PerspectiveCamera, width: number, height: number, inside: boolean): Anchor[] => {
		center.fromArray(middle).project(camera);
		return spots.flatMap(({ name, on, at, out }) => {
			if (name.startsWith('seat-') !== inside) return [];
			on.localToWorld(spot.copy(at));
			if (out) {
				const toward = out.dot(camera.position) - out.dot(spot);
				if (toward < 0.12 * camera.position.distanceTo(spot)) return [];
			}
			spot.project(camera);
			return {
				text: name,
				x: ((spot.x + 1) / 2) * width,
				y: ((1 - spot.y) / 2) * height,
				side: spot.x < center.x ? -1 : 1
			};
		});
	};
}
