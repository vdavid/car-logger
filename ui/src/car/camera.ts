/** The camera around the car, as numbers only. Radians; azimuth 0 looks at the front, 90° at the car's left. */

import type { Openness, OpeningNode } from '../logic/doors';
import type { Side } from '../guides/types';
import type { LivingCar } from '../logic/living';

export interface View {
	azimuth: number;
	elevation: number;
	/** 1 has room for the car's whole length across; more is closer, as far as its height allows. */
	zoom: number;
	/** What it looks at, in meters. The middle of the car when missing. */
	at?: readonly [number, number, number];
	/** Meters across and up that have to fit, in place of `zoom`. */
	span?: readonly [number, number];
	/** A finger doesn't turn it: around a point on the road ahead, the car would swing out of the picture. */
	fixed?: boolean;
}

const degrees = Math.PI / 180;
export const verticalFovDegrees = 26;
const halfFov = Math.tan((verticalFovDegrees * degrees) / 2);
export const middle = [0, 0.7, 0] as const;

/** From the front left when parked, from behind on the road, as the driver sits. */
export const parkedView: View = { azimuth: 38 * degrees, elevation: 11 * degrees, zoom: 1.16 };
export const drivingView: View = {
	azimuth: 205 * degrees,
	elevation: 15 * degrees,
	zoom: 1.46,
	at: [0.3, 0.66, 0]
};
/** Behind and above, along the road. The car stands low in the picture, and 80 m of road fit over it. */
export const roadView: View = {
	azimuth: 184 * degrees,
	elevation: 13.8 * degrees,
	zoom: 1,
	at: [0, 0, 6.6],
	span: [6.8, 9.2],
	fixed: true
};

/** High up, so the parts inside don't hide each other. A wide box gets the car lying across it. */
export function energyView(near: boolean, wide: boolean): View {
	if (near)
		return {
			azimuth: (wide ? 30 : 20) * degrees,
			elevation: 42 * degrees,
			zoom: 1,
			at: [0.08, 0.5, 1.3],
			span: [1.75, 1.45]
		};
	return wide
		? {
				azimuth: 58 * degrees,
				elevation: 40 * degrees,
				zoom: 1,
				at: [0, 0.6, 0.1],
				span: [4.7, 3.1]
			}
		: {
				azimuth: 23 * degrees,
				elevation: 48 * degrees,
				zoom: 1,
				at: [-0.03, 0.5, 0.1],
				span: [3.5, 4.5]
			};
}

/** Only what turns, from in front and a little above, as wide as the half shafts reach. */
export const drivetrainView: View = {
	azimuth: 16 * degrees,
	elevation: 19 * degrees,
	zoom: 1,
	at: [0, 0.5, 1.5],
	span: [1.72, 1]
};

/** Into the open cabin, from above and ahead, so every seat shows its front. A wide box gets the car lying across it. */
export function cabinView(wide: boolean): View {
	return wide
		? {
				azimuth: 62 * degrees,
				elevation: 56 * degrees,
				zoom: 1,
				at: [0, 0.7, -0.35],
				span: [3.9, 2.35]
			}
		: {
				azimuth: 14 * degrees,
				elevation: 57 * degrees,
				zoom: 1,
				at: [0, 0.65, -0.3],
				span: [2.5, 3.75]
			};
}

/** Parked, the car turns to show what's open: its right side, or its back. Otherwise it stays. */
export function viewOf(
	doors: Record<OpeningNode, Openness>,
	windows: LivingCar['windows'] = {}
): View {
	const open = (...nodes: OpeningNode[]) => nodes.some((node) => doors[node] === 'open');
	const left = open('door-fl', 'door-rl') || !!windows.fl || !!windows.rl;
	const right = open('door-fr', 'door-rr') || !!windows.fr || !!windows.rr;
	const back = open('tailgate') && !open('hood');
	const side = right && !left ? -1 : 1;
	// A raised tailgate makes the car longer.
	const zoom = back ? 1 : parkedView.zoom;
	return { ...parkedView, azimuth: (back ? 145 * degrees : parkedView.azimuth) * side, zoom };
}

/** Around and up in degrees, then the point it looks at and the meters that have to fit when nothing's near. */
const sides: Record<Side, [number, number, [number, number, number], [number, number]]> = {
	front: [8, 14, [0, 0.72, 1], [2.6, 1.9]],
	'front-left': [38, 13, [0, 0.72, 0], [4.7, 2.3]],
	'front-right': [-38, 13, [0, 0.72, 0], [4.7, 2.3]],
	left: [76, 10, [0, 0.72, 0], [5, 2.2]],
	right: [-76, 10, [0, 0.72, 0], [5, 2.2]],
	rear: [188, 14, [0, 0.78, -1], [2.7, 2]],
	'rear-left': [142, 14, [0, 0.72, 0], [4.7, 2.3]],
	'rear-right': [-142, 14, [0, 0.72, 0], [4.7, 2.3]],
	top: [0, 78, [0, 0.7, 0], [2.4, 5]],
	bay: [14, 46, [0, 0.78, 1.45], [1.75, 1.35]],
	'under-front': [28, -24, [0, 0.3, 1.2], [2.3, 1.6]],
	'under-rear': [152, -24, [0, 0.3, -1.1], [2.3, 1.6]],
	cabin: [196, 44, [0, 0.8, 0.5], [1.8, 1.3]],
	boot: [172, 38, [0, 0.6, -1.75], [1.7, 1.3]]
};
/** For a maintenance guide. `near` fills the picture, with enough around it to see where on the car it is. */
export function sideView(
	side: Side,
	wide: boolean,
	near?: { at: readonly number[]; radius: number; from?: readonly [number, number] }
): View & Required<Pick<View, 'at' | 'span'>> {
	const [around, up, at, span] = sides[side];
	const [azimuth, elevation] = near?.from ?? [around, up];
	const view = { azimuth: azimuth * degrees, elevation: elevation * degrees, zoom: 1 };
	if (!near) return { ...view, at, span };
	const reach = Math.min(Math.max(near.radius * 2.9, 0.62), span[0]);
	const [x, y, z] = near.at;
	return { ...view, at: [x, y, z], span: [reach * (wide ? 1.3 : 1.15), reach] };
}

const radiansPerPixel = 0.008;

export function turned(view: View, dx: number, dy: number): View {
	if (view.fixed) return view;
	const elevation = view.elevation + dy * radiansPerPixel;
	// From below, a finger keeps it there: it never goes through the floor.
	const [low, high] = view.elevation < 0 ? [-80, -2] : [2, 80];
	return {
		...view,
		azimuth: view.azimuth - dx * radiansPerPixel,
		elevation: Math.min(high * degrees, Math.max(low * degrees, elevation))
	};
}

/** How far the camera stands. From above, the car's length stands upright in the box. */
export function distance(view: View, width: number, height: number): number {
	if (view.span) {
		const [across, up] = view.span;
		return Math.max((across * height) / width, up) / 2 / halfFov;
	}
	const depth = 2.35 * Math.abs(Math.cos(view.azimuth)) + Math.abs(Math.sin(view.azimuth));
	const upright = 0.95 * Math.cos(view.elevation) + depth * Math.sin(view.elevation);
	return Math.max((2.5 * height) / width / view.zoom, upright) / halfFov + 1.2;
}

/** The same view, at the turn count nearest `from`, so easing never takes the long way round. */
export function nearestTurn(from: number, view: View): View {
	const full = Math.PI * 2;
	return { ...view, azimuth: view.azimuth + Math.round((from - view.azimuth) / full) * full };
}

/** A camera on its way from one view to another: where it is, `t` from 0 to 1. Slow at both ends. */
export function flight(from: Stand, to: Stand, t: number): Stand {
	const e = t * t * t * (t * (6 * t - 15) + 10);
	const mix = (a: number, b: number) => a + (b - a) * e;
	// Going round the side, the car is longest across, so the camera backs off a little on the way.
	const swing = Math.min(1, Math.abs(to.azimuth - from.azimuth) / Math.PI);
	// Between above and below it goes past the bumper, so it needs room.
	const dive = from.elevation * to.elevation < 0 ? 0.9 : 0;
	return {
		azimuth: mix(from.azimuth, to.azimuth),
		elevation: mix(from.elevation, to.elevation),
		away: mix(from.away, to.away) * (1 + (0.16 * swing + dive) * Math.sin(Math.PI * e)),
		at: from.at.map((value, axis) => mix(value, to.at[axis]))
	};
}
/** Where a camera stands, in numbers. */
export interface Stand {
	azimuth: number;
	elevation: number;
	away: number;
	at: readonly number[];
}

/** One easing step, the same speed at any frame rate; it lands exactly on `to`. */
export function ease(from: number, to: number, elapsedMs: number): number {
	const next = to + (from - to) * Math.exp(-elapsedMs / 130);
	return Math.abs(next - to) < 0.0005 ? to : next;
}
