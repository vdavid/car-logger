import { barShare } from '../logic/power';
import { runs, traceMs, type Moment } from '../logic/trace';

export interface PowerFrame {
	width: number;
	height: number;
	now: number;
	trace: Moment[];
	/** Where the bar ends right now, -1 to 1, on its way to the last reading. */
	share: number;
	/** How much of the engine's light is there, 0 to 1. */
	warm: number;
	/** 1 for a value on time, 0 for an old one. */
	fresh: number;
	/** How far the light has run, in pixels. Undefined without any. */
	run?: number;
	/** The highest of late, 0 to 1. */
	peaks: { out: number; in: number };
	/** Whether the trace reaches up to the bar. */
	known: boolean;
}
type Rgb = [number, number, number];
export type Colors = Record<'out' | 'in' | 'fuel' | 'ink', Rgb>;

/** The app's own colors, from the page. */
export function colorsOf(element: Element): Colors {
	const style = getComputedStyle(element);
	const rgb = (name: string): Rgb => {
		const hex = parseInt(style.getPropertyValue(name).trim().slice(1), 16);
		return [hex >> 16, (hex >> 8) & 255, hex & 255];
	};
	return { out: rgb('--use'), in: rgb('--charge'), fuel: rgb('--fuel'), ink: rgb('--ink') };
}
const rgba = ([r, g, b]: Rgb, alpha: number) => `rgba(${r},${g},${b},${alpha})`;
const pale = (color: Rgb): Rgb => color.map((c) => c + (255 - c) * 0.65) as Rgb;

/** Between two lights. */
export const lightGap = 92;
const tail = 54;
const ticks = [5, 10, 20].map(barShare);

/** Seen from above the bar down: now is the bar, and what was sinks away under it. */
export function drawPower(ctx: CanvasRenderingContext2D, colors: Colors, frame: PowerFrame) {
	const { width, height, now, trace, share, warm, fresh, run, peaks, known } = frame;
	const middle = width / 2;
	const reach = middle - 8;
	/** Without room for the trace, the bar is all there is. */
	const barOnly = height < 38;
	const line = barOnly ? Math.min(17, height / 2) : Math.min(17, height * 0.28);
	const depth = height - line;
	const y = (at: number) => line + ((now - at) / traceMs) * depth;
	const x = (share: number) => middle + share * reach;
	const down = (color: Rgb, top: number) => {
		const gradient = ctx.createLinearGradient(0, line, 0, height);
		gradient.addColorStop(0, rgba(color, top));
		gradient.addColorStop(0.45, rgba(color, top * 0.42));
		gradient.addColorStop(1, rgba(color, 0));
		return gradient;
	};
	const glow = (cx: number, rx: number, ry: number, color: Rgb, alpha: number) => {
		ctx.save();
		ctx.translate(cx, line);
		ctx.scale(rx, ry);
		const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
		for (const at of [0, 0.25, 0.5, 0.75, 1])
			gradient.addColorStop(at, rgba(color, alpha * (1 - at) ** 2));
		ctx.fillStyle = gradient;
		ctx.fillRect(-1, -1, 2, 2);
		ctx.restore();
	};

	ctx.clearRect(0, 0, width, height);

	// The scale: 5, 10, and 20 kW each way.
	ctx.fillStyle = rgba(colors.ink, 0.1);
	ctx.fillRect(middle - reach, line - 1, reach * 2, 2);
	ctx.fillStyle = rgba(colors.ink, 0.2);
	for (const tick of ticks)
		for (const at of [-tick, tick]) ctx.fillRect(x(at) - 0.5, line - 4, 1, 8);

	// The engine: a warm light around the middle. It has no length, since nobody measures its power.
	if (warm > 0) glow(middle, Math.min(170, reach), line, colors.fuel, 0.5 * warm);

	// What was, in its colors, one side at a time.
	const past = barOnly ? [] : runs(trace);
	const lines = past.map((moments, i, all) => {
		const points = moments.map(({ at, share }): [number, number] => [x(share), y(at)]);
		if (known && i === all.length - 1) points.push([x(share), line]);
		return points;
	});
	for (const [side, left] of [
		['in', 0],
		['out', middle]
	] as const) {
		ctx.save();
		ctx.beginPath();
		ctx.rect(left, line, middle, depth);
		ctx.clip();
		for (const points of lines) {
			if (points.length < 2) continue;
			const curve = new Path2D();
			curve.moveTo(...points[0]);
			for (let i = 1; i < points.length - 1; i++) {
				const [[px, py], [nx, ny]] = [points[i], points[i + 1]];
				curve.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2);
			}
			curve.lineTo(...points[points.length - 1]);
			const area = new Path2D(curve);
			area.lineTo(middle, points[points.length - 1][1]);
			area.lineTo(middle, points[0][1]);
			ctx.fillStyle = down(colors[side], 0.5);
			ctx.fill(area);
			ctx.lineJoin = 'round';
			ctx.strokeStyle = down(colors[side], 0.28);
			ctx.lineWidth = 6;
			ctx.stroke(curve);
			ctx.strokeStyle = down(colors[side], 1);
			ctx.lineWidth = 1.5;
			ctx.stroke(curve);
		}
		ctx.restore();
	}
	// When the engine ran: a warm thread down the middle.
	ctx.fillStyle = down(colors.ink, 0.22);
	if (!barOnly) ctx.fillRect(middle - 0.5, line, 1, depth);
	ctx.fillStyle = down(colors.fuel, 0.95);
	for (const moments of past) {
		const newest = moments[moments.length - 1];
		moments.forEach((moment, i) => {
			if (!moment.engine) return;
			const next = moments[i + 1];
			const top = next ? y(next.at) : known && newest === trace.at(-1) ? line : y(moment.at);
			ctx.fillRect(middle - 1.5, top, 3, Math.max(0, Math.min(height, y(moment.at)) - top));
		});
	}

	// Now.
	const side = share < 0 ? 'in' : 'out';
	const way = share < 0 ? -1 : 1;
	const length = Math.abs(share) * reach;
	if (length > 0.5 && fresh > 0) {
		const color = colors[side];
		const strength = (0.45 + 0.55 * Math.abs(share)) * fresh;
		const end = middle + way * length;
		const from = Math.min(middle, end);
		// The haze around it, as on the floor under the car.
		const haze = ctx.createLinearGradient(0, 0, 0, line * 2);
		for (const at of [0, 0.25, 0.5, 0.75, 1])
			haze.addColorStop(at, rgba(color, 0.8 * strength * (1 - Math.abs(at - 0.5) * 2) ** 2));
		ctx.fillStyle = haze;
		ctx.fillRect(from, 0, length, line * 2);
		ctx.save();
		ctx.beginPath();
		if (way > 0) ctx.rect(end, 0, width - end, line * 2);
		else ctx.rect(0, 0, end, line * 2);
		ctx.clip();
		glow(end, line, line, color, 0.8 * strength);
		ctx.restore();

		const body = ctx.createLinearGradient(middle, 0, end, 0);
		body.addColorStop(0, rgba(color, 0.35 * fresh));
		body.addColorStop(1, rgba(color, (0.75 + 0.25 * Math.abs(share)) * fresh));
		ctx.fillStyle = body;
		ctx.fillRect(from, line - 3, length, 6);

		if (run !== undefined) {
			// Out of the middle, or into it. Bright in front, so a still shows the way too.
			ctx.save();
			ctx.beginPath();
			ctx.rect(from, 0, length, line * 2);
			ctx.clip();
			const bright = pale(color);
			for (let head = run % lightGap; head < length + tail; head += lightGap) {
				const rim = Math.min(1, head / 24);
				const at = way > 0 ? middle + head : end + head;
				const light = ctx.createLinearGradient(at - tail, 0, at, 0);
				light.addColorStop(0, rgba(bright, 0));
				light.addColorStop(0.92, rgba(bright, 0.8 * rim * fresh));
				light.addColorStop(1, rgba(bright, 0));
				ctx.fillStyle = light;
				ctx.fillRect(at - tail, line - 3, tail, 6);
			}
			ctx.restore();
		}
		ctx.fillStyle = rgba(pale(color), 0.95 * fresh);
		ctx.fillRect(end - 1.25, line - 7, 2.5, 14);
	}

	// The highest of late, once it's clear of the bar.
	for (const [which, sign] of [
		['out', 1],
		['in', -1]
	] as const) {
		const clear = (peaks[which] - Math.max(0, share * sign)) * reach;
		if (clear <= 4) continue;
		ctx.fillStyle = rgba(colors[which], 0.8 * Math.min(1, (clear - 4) / 10));
		ctx.fillRect(x(peaks[which] * sign) - 1, line - 5, 2, 10);
	}

	// The middle: the battery's place, warm while the engine runs.
	ctx.fillStyle = rgba(colors.ink, 0.55);
	ctx.fillRect(middle - 1, line - 7, 2, 14);
	if (warm > 0) {
		ctx.fillStyle = rgba(colors.fuel, warm);
		ctx.beginPath();
		ctx.arc(middle, line, 5 * warm, 0, Math.PI * 2);
		ctx.fill();
	}
}
