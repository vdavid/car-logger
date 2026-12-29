/** The camera around the car, as numbers only. Radians; azimuth 0 looks at the front, 90° at the car's left. */

import type { Openness, OpeningNode } from '../logic/doors';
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

const radiansPerPixel = 0.008;

export function turned(view: View, dx: number, dy: number): View {
	if (view.fixed) return view;
	const elevation = view.elevation + dy * radiansPerPixel;
	return {
		...view,
		azimuth: view.azimuth - dx * radiansPerPixel,
		elevation: Math.min(80 * degrees, Math.max(2 * degrees, elevation))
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
	return {
		azimuth: mix(from.azimuth, to.azimuth),
		elevation: mix(from.elevation, to.elevation),
		away: mix(from.away, to.away) * (1 + 0.16 * swing * Math.sin(Math.PI * e)),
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
