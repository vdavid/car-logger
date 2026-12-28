/** The camera around the car, as numbers only. Radians; azimuth 0 looks at the front, 90° at the car's left. */

export interface View {
	azimuth: number;
	elevation: number;
	/** 1 has room for the car's whole length across; more is closer, as far as its height allows. */
	zoom: number;
}

const degrees = Math.PI / 180;
export const verticalFovDegrees = 26;
const halfFov = Math.tan((verticalFovDegrees * degrees) / 2);

/** From the front left when parked, from behind on the road, as the driver sits. */
export const parkedView: View = { azimuth: 38 * degrees, elevation: 11 * degrees, zoom: 1.16 };
export const drivingView: View = { azimuth: 205 * degrees, elevation: 15 * degrees, zoom: 1.35 };

const radiansPerPixel = 0.008;

export function turned(view: View, dx: number, dy: number): View {
	const elevation = view.elevation + dy * radiansPerPixel;
	return {
		...view,
		azimuth: view.azimuth - dx * radiansPerPixel,
		elevation: Math.min(80 * degrees, Math.max(2 * degrees, elevation))
	};
}

/** How far the camera stands. From above, the car's length stands upright in the box. */
export function distance(view: View, width: number, height: number): number {
	const depth = 2.35 * Math.abs(Math.cos(view.azimuth)) + Math.abs(Math.sin(view.azimuth));
	const upright = 0.95 * Math.cos(view.elevation) + depth * Math.sin(view.elevation);
	return Math.max((2.5 * height) / width / view.zoom, upright) / halfFov + 1.2;
}

/** The same view, at the turn count nearest `from`, so easing never takes the long way round. */
export function nearestTurn(from: number, view: View): View {
	const full = Math.PI * 2;
	return { ...view, azimuth: view.azimuth + Math.round((from - view.azimuth) / full) * full };
}

/** One easing step, the same speed at any frame rate; it lands exactly on `to`. */
export function ease(from: number, to: number, elapsedMs: number): number {
	const next = to + (from - to) * Math.exp(-elapsedMs / 130);
	return Math.abs(next - to) < 0.0005 ? to : next;
}
