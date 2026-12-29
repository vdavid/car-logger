/**
 * The three things on the car that move by the page's own clock: turn signals, wipers, and the belt that reminds.
 * Each says how it looks `ms` after it started, and when it next looks different, so nothing draws in between.
 */

/** Milliseconds between two frames of a movement. */
export const frameMs = 1000 / 30;

/** About 85 a minute, like the car's own. */
const blinkMs = 700;
const litMs = 360;
/** The bulb warms up and cools down. */
const rampMs = 70;

export function blink(ms: number): { level: number; next: number } {
	const at = ms % blinkMs;
	if (at < rampMs) return { level: at / rampMs, next: frameMs };
	if (at < litMs) return { level: 1, next: litMs - at };
	if (at < litMs + rampMs) return { level: 1 - (at - litMs) / rampMs, next: frameMs };
	return { level: 0, next: blinkMs - at };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Up and back, then a rest at the bottom. */
const sweepMs = 1300;
const wipeMs = 1900;

export function wipe(ms: number): { angle: number; next: number } {
	const at = ms % wipeMs;
	if (at >= sweepMs) return { angle: 0, next: wipeMs - at };
	return { angle: smooth(1 - Math.abs((2 * at) / sweepMs - 1)), next: frameMs };
}

const nagMs = 2000;
const nagFor = 10_000;

/** How far the belt is drawn over the person, 0 to 1. After ten seconds it rests for good. */
export function nag(ms: number): { worn: number; next: number } {
	if (ms >= nagFor) return { worn: 0, next: Infinity };
	const at = ms % nagMs;
	if (at < 800) return { worn: smooth(at / 800), next: frameMs };
	if (at < 1100) return { worn: 1, next: 1100 - at };
	if (at < 1700) return { worn: smooth(1 - (at - 1100) / 600), next: frameMs };
	return { worn: 0, next: nagMs - at };
}
