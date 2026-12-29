/** Where things of the car are in the picture, so a screen can put a label there. */
import { Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { OpeningNode } from '../logic/doors';
import { corners, seats, type Corner, type Seat } from '../logic/living';
import { places as seatPlaces } from './people';

export type PlaceName = `wheel-${Corner}` | `window-${Corner}` | `seat-${Seat}` | OpeningNode;
export interface Place {
	/** Pixels from the top left of the car's box. */
	x: number;
	y: number;
	/** It faces the viewer. What's false is on the car's far side, so a label there would point through the car. */
	visible: boolean;
}
/** Empty in the glass look, which has its own labels. */
export type Places = Partial<Record<PlaceName, Place>>;

interface Spot {
	name: PlaceName;
	/** What it moves with. */
	on: Object3D;
	at: Vector3;
	/** Which way it faces. Seats have none: they only count with the roof off. */
	out?: Vector3;
}

/** `car` has to stand closed. Points are in the car's own meters. */
export function createPlaces(car: Object3D) {
	const spots: Spot[] = [];
	const add = (name: PlaceName, node: string, at: number[], out?: number[]) => {
		const on = car.getObjectByName(node) ?? car;
		const from = new Vector3().fromArray(at);
		const to = out && from.clone().add(new Vector3().fromArray(out));
		on.worldToLocal(from);
		spots.push({ name, on, at: from, out: to && on.worldToLocal(to).sub(from) });
	};
	for (const corner of corners) {
		const [front, side] = [corner[0] === 'f', corner[1] === 'l' ? 1 : -1];
		const door = `door-${corner}` as const;
		add(`wheel-${corner}`, '-', [0.86 * side, 0.32, front ? 1.416 : -1.372], [side, 0, 0]);
		add(door, door, [0.86 * side, 0.72, front ? 0.36 : -0.66], [side, 0, 0]);
		add(`window-${corner}`, door, [0.65 * side, 1.25, front ? 0.22 : -0.68], [side, 0.2, 0]);
	}
	add('tailgate', 'tailgate', [0, 0.95, -2.2], [0, 0.1, -1]);
	add('hood', 'hood', [0, 0.95, 1.72], [0, 0.7, 0.7]);
	for (const { seat } of seats) {
		const [x, y, z] = seatPlaces[seat].at;
		add(`seat-${seat}`, '-', [x, y + 0.3, z]);
	}

	const [spot, out] = [new Vector3(), new Vector3()];
	return (camera: PerspectiveCamera, width: number, height: number, inside: boolean): Places => {
		const places: Places = {};
		for (const { name, on, at, out: local } of spots) {
			on.localToWorld(spot.copy(at));
			let visible = inside;
			if (local) {
				out.copy(local).transformDirection(on.matrixWorld);
				const toward = out.dot(camera.position) - out.dot(spot);
				visible = toward > 0.12 * camera.position.distanceTo(spot);
			}
			spot.project(camera);
			places[name] = { x: ((spot.x + 1) / 2) * width, y: ((1 - spot.y) / 2) * height, visible };
		}
		return places;
	};
}
