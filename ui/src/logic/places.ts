/** What's written on the picture of the car, at the places it's about. Everything in pixels. */

import { placeLabels, type Anchor } from '../car/labels';
import { openings, type OpeningNode, type Openness } from './doors';
import { number } from './format';
import { frontSeats } from './inside';
import type { Reading } from './reading';
import { howOpen, windows, type WindowsOpen } from './windows';

export const tires = [
	{ key: 'tire_fl_bar', place: 'wheel-fl', name: 'Front left' },
	{ key: 'tire_fr_bar', place: 'wheel-fr', name: 'Front right' },
	{ key: 'tire_rl_bar', place: 'wheel-rl', name: 'Rear left' },
	{ key: 'tire_rr_bar', place: 'wheel-rr', name: 'Rear right' }
] as const;

export interface Note {
	/** The place it's about, one per note. */
	place: string;
	/** Above the text, when the place alone doesn't say it. */
	name?: string;
	text: string;
	unit?: string;
	old?: boolean;
	warn?: boolean;
	/** The middle of the text. */
	atX: number;
	atY: number;
	/** Where its line starts. Missing when it stands right at its place. */
	from?: { x: number; y: number };
}

/** `Anchor.text` is the place's name here: `wheel-fl`, `door-fl`, `window-fl`, `tailgate`, `hood`, `seat-driver`. */
const find = (anchors: Anchor[], place: string) => anchors.find(({ text }) => text === place);
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Between the wheels, in meters: across, and along. */
const track = 1.54;
const wheelbase = 2.78;

/**
 * Each pressure stands under its wheel. The car hides the wheels on its far side, so those get their name too, and stand
 * over the roof. All four wheels have to be known, or it can't tell which ones those are.
 */
export function tireNotes(
	anchors: Anchor[],
	readings: Record<string, Reading>,
	width: number,
	height: number
): Note[] {
	const [fl, fr, rl, rr] = tires.map(({ place }) => find(anchors, place));
	if (!fl || !fr || !rl || !rr) return [];
	const meter = Math.hypot((fr.x - fl.x) / track, (rl.x - fl.x) / wheelbase);
	const pairs: Record<string, [Anchor, Anchor]> = {
		'wheel-fl': [fr, rr],
		'wheel-rl': [fr, rr],
		'wheel-fr': [fl, rl],
		'wheel-rr': [fl, rl]
	};
	return tires.flatMap(({ key, place, name }): Note[] => {
		const reading = readings[key];
		const wheel = find(anchors, place)!;
		if (!reading || reading.kind === 'missing' || reading.num === undefined) return [];
		const [a, b] = pairs[place];
		const hidden =
			wheel.y < Math.min(a.y, b.y) &&
			wheel.x > Math.min(a.x, b.x) - 0.1 * meter &&
			wheel.x < Math.max(a.x, b.x) + 0.1 * meter;
		return [
			{
				place,
				name: hidden ? name : undefined,
				text: number(reading.num, 1),
				unit: 'bar',
				old: reading.kind === 'old',
				atX: within(wheel.x, 40, width - 40),
				atY: within(wheel.y + meter * (hidden ? -1.45 : 0.62), hidden ? 34 : 14, height - 14)
			}
		];
	});
}

/** What's open, with a line to it. */
export function openNotes(
	anchors: Anchor[],
	doors: Record<OpeningNode, Openness>,
	open: WindowsOpen,
	width: number,
	height: number
): Note[] {
	const words = new Map<string, string>();
	for (const { node } of openings) if (doors[node] === 'open') words.set(node, 'Open');
	for (const { place } of windows) {
		const text = howOpen(open[place] ?? 0);
		if (text) words.set(place, text[0].toUpperCase() + text.slice(1));
	}
	const named = anchors.flatMap((anchor) => {
		const text = words.get(anchor.text);
		return text ? [{ ...anchor, text, place: anchor.text }] : [];
	});
	return (
		placeLabels(named, width, height) as (ReturnType<typeof placeLabels>[number] & {
			place: string;
		})[]
	).map(({ place, text, atX, atY, x, y }) => ({ place, text, atX, atY, from: { x, y } }));
}

/** How warm the front seats are, on the seats. */
export function seatNotes(anchors: Anchor[], readings: Record<string, Reading>): Note[] {
	return frontSeats.flatMap(({ key, place }): Note[] => {
		const seat = find(anchors, place);
		const reading = readings[key];
		if (!seat || !reading || reading.kind === 'missing' || reading.num === undefined) return [];
		const text = number(reading.num);
		return [
			{
				place,
				name: 'Seat',
				text,
				unit: '°C',
				old: reading.kind === 'old',
				atX: seat.x,
				atY: seat.y
			}
		];
	});
}
