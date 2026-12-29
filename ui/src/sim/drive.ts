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
	[44, 34],
	[50, 29],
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

/**
 * What the battery's current does, in amps, positive leaving it. In this order: setting off, slowing down, the street, coasting, the engine joining,
 * the engine alone, the engine charging too, a glide without it, a long braking, a red light where the engine starts to charge, and home.
 */
const current: [number, number][] = [
	[8, 2.6],
	[10, 62],
	[12, 40],
	[17, 26],
	[20, 14],
	[21, -16],
	[24, -26],
	[27, -8],
	[29, 78],
	[33, 52],
	[37, 24],
	[43, 28],
	[45, 0.4],
	[50, 0.6],
	[53, 92],
	[57, 108],
	[62, 55],
	[65, 0.8],
	[73, 0.5],
	[76, -24],
	[85, -36],
	[88, 22],
	[93, 34],
	[96, 40],
	[100, 18],
	[101, 0.5],
	[104, 0.4],
	[107, -118],
	[111, -74],
	[114, 2.8],
	[125, 3],
	[128, -20],
	[136, -17],
	[138, 2.9],
	[140, 3],
	[143, 84],
	[147, 46],
	[151, 20],
	[158, 23],
	[160, 0.5],
	[163, 0.4],
	[165, -48],
	[168, -20],
	[170, 11],
	[177, 9],
	[179, -12],
	[181, 2.7],
	[184, 2.8],
	[187, 19],
	[193, 9],
	[196, 2.6]
];
/** It idles faster than it needs to while it warms up. */
const engine: [number, number][] = [
	[53, 0],
	[54, 1280],
	[57, 2700],
	[62, 2100],
	[66, 1650],
	[76, 1800],
	[94, 1700],
	[95, 0],
	[125, 0],
	[126, 1290],
	[137, 1280],
	[138, 0]
];
/** A foot is never quite still. */
const ripple = (amps: number, t: number) =>
	Math.abs(amps) < 8 ? amps : amps * (1 + 0.07 * Math.sin(t * 2.1) + 0.05 * Math.sin(t * 5.3));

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
	// The car answers these about once a second.
	const beat = Math.floor(t);
	const speed = Math.max(0, between(speeds, t));
	const gear = t < 6 || t >= 203 ? 'P' : on(t, 182, 203) ? 'R' : 'D';
	const slowing = on(t, 20, 27) || on(t, 104, 140) || on(t, 162, 184) || on(t, 193, 205);
	const seen = (from: number, to: number) => (on(t, from, to) ? 'solid' : 'faded');
	return {
		speed_kmh: Math.round(speed),
		gear,
		rpm: Math.round(between(engine, beat)),
		hv_current_a: ripple(between(current, beat), beat),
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
