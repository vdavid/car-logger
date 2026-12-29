/** A whole little drive of three and a half minutes, over and over: `?scene=drive`. `&t=70` starts at 70 seconds in and holds. */
type Values = Record<string, number | string>;

/** Seconds, and what the car does from there to the next one. */
const speeds: [at: number, kmh: number][] = [
	[0, 0],
	[8, 0],
	// The parking lot.
	[12, 10],
	[20, 18],
	[27, 12],
	// The street.
	[33, 30],
	[52, 31],
	// The road, with a car ahead from 64 on.
	[62, 70],
	[104, 71],
	// A red light.
	[114, 0],
	[140, 0],
	[147, 30],
	[162, 30],
	// The lot again, and back into the spot.
	[168, 11],
	[178, 9],
	[181, 0],
	[184, 0],
	[186, 4],
	[194, 3],
	[196, 0],
	[210, 0]
];
export const driveSeconds = 210;

/** A straight line between the two points around `t`. */
function between(points: [number, number][], t: number): number {
	const after = points.findIndex(([at]) => at > t);
	if (after < 1) return points.at(after === 0 ? 0 : -1)![1];
	const [[from, a], [to, b]] = [points[after - 1], points[after]];
	return a + ((b - a) * (t - from)) / (to - from);
}
/** Meters to the car ahead. It closes in, keeps its distance, brakes for the light, and turns off after it. */
const lead: [number, number][] = [
	[64, 79],
	[74, 42],
	[84, 34],
	[92, 47],
	[104, 38],
	[114, 6],
	[140, 6],
	[147, 24],
	[152, 45]
];
const on = (t: number, from: number, to: number) => t >= from && t < to;

export function littleDrive(seconds: number): Values {
	const t = seconds % driveSeconds;
	const speed = Math.max(0, between(speeds, t));
	const gear = t < 6 || t >= 203 ? 'P' : on(t, 182, 203) ? 'R' : 'D';
	const slowing = on(t, 20, 27) || on(t, 104, 140) || on(t, 162, 184) || on(t, 193, 205);
	const seen = (from: number, to: number) => (on(t, from, to) ? 'solid' : 'faded');
	return {
		speed_kmh: Math.round(speed),
		gear,
		rpm: on(t, 52, 104) ? 1750 : 0,
		hv_current_a: speed === 0 ? 3 : slowing ? -45 : on(t, 52, 62) ? 60 : 24,
		lights: t < 7 || t >= 206 ? 'off' : 'low',
		brake_lights: slowing || t < 7 ? 'on' : 'off',
		turn: on(t, 28, 33) || on(t, 136, 145) ? 'left' : on(t, 160, 168) ? 'right' : 'off',
		parking_brake: 'off',
		belt_driver: t < 4 || t >= 206 ? 'off' : 'on',
		seat_passenger: 'occupied',
		belt_passenger: t < 11 || t >= 206 ? 'off' : 'on',
		speed_limit_kmh: on(t, 33, 56) || on(t, 149, 162) ? 30 : on(t, 56, 149) ? 70 : 'none',
		lane_left: t < 104 ? seen(46, 104) : seen(149, 160),
		lane_right: on(t, 88, 90) ? 'orange' : t < 104 ? seen(38, 104) : seen(144, 164),
		lane_departure: on(t, 88, 90) ? 'warning' : 'none',
		...(on(t, 64, 152) && { lead_m: between(lead, t) })
	};
}
