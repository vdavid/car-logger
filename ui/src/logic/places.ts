/** What's written on the picture of the car, at the places it's about. Everything in pixels. */

import { fit, named, reachOf, type Anchor, type Placed, type Wish } from '../car/labels';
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

interface Words {
	/** The place it's about, one per note. */
	place: string;
	/** Above the text, when the place alone doesn't say it. */
	name?: string;
	text: string;
	unit?: string;
	old?: boolean;
}
export type NoteWish = Words & Wish;
export type Note = Placed<NoteWish>;

/** Sizes as in `Notes.svelte`. The font's lines are 1.3 times its size. */
function sized({ name, text, unit }: Words): Pick<Wish, 'half' | 'up' | 'down'> {
	const line = reachOf(text, 19) + (unit ? reachOf(unit, 15) + 2 : 0);
	return { half: Math.max(line, name ? reachOf(name, 15) : 0), up: name ? 34 : 13, down: 13 };
}

/** The first ones choose first. Each keeps off the others and inside the picture. */
export const placeNotes = (
	wishes: NoteWish[],
	width: number,
	height: number,
	top: number
): Note[] => fit(wishes, width, height, top);

/** `Anchor.text` is the place's name here: `wheel-fl`, `door-fl`, `window-fl`, `tailgate`, `hood`, `seat-driver`. */
const find = (anchors: Anchor[], place: string) => anchors.find(({ text }) => text === place);

/** Between the wheels, in meters: across, and along. */
const track = 1.54;
const wheelbase = 2.78;

/**
 * Each pressure stands under its wheel. The car hides the wheels on its far side, so those get their name too, and stand
 * over the roof. All four wheels have to be known, or it can't tell which ones those are.
 */
export function tireNotes(anchors: Anchor[], readings: Record<string, Reading>): NoteWish[] {
	const [fl, fr, rl, rr] = tires.map(({ place }) => find(anchors, place));
	if (!fl || !fr || !rl || !rr) return [];
	const meter = Math.hypot((fr.x - fl.x) / track, (rl.x - fl.x) / wheelbase);
	const pairs: Record<string, [Anchor, Anchor]> = {
		'wheel-fl': [fr, rr],
		'wheel-rl': [fr, rr],
		'wheel-fr': [fl, rl],
		'wheel-rr': [fl, rl]
	};
	return tires.flatMap(({ key, place, name }): NoteWish[] => {
		const reading = readings[key];
		const wheel = find(anchors, place)!;
		if (!reading || reading.kind === 'missing' || reading.num === undefined) return [];
		const [a, b] = pairs[place];
		const hidden =
			wheel.y < Math.min(a.y, b.y) &&
			wheel.x > Math.min(a.x, b.x) - 0.1 * meter &&
			wheel.x < Math.max(a.x, b.x) + 0.1 * meter;
		const words = {
			place,
			name: hidden ? name : undefined,
			text: number(reading.num, 1),
			unit: 'bar',
			old: reading.kind === 'old'
		};
		return [
			{
				...words,
				...sized(words),
				x: wheel.x,
				y: wheel.y + meter * (hidden ? -1.45 : 0.62),
				// Behind the car, a line would end at nothing in sight. Its name says enough.
				to: hidden ? undefined : { x: wheel.x, y: wheel.y, line: 'far' }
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
): NoteWish[] {
	const words = new Map<string, string>();
	for (const { node } of openings) if (doors[node] === 'open') words.set(node, 'Open');
	for (const { place } of windows) {
		const text = howOpen(open[place] ?? 0);
		if (text) words.set(place, text[0].toUpperCase() + text.slice(1));
	}
	return anchors
		.toSorted((a, b) => a.y - b.y)
		.flatMap((anchor): NoteWish[] => {
			const text = words.get(anchor.text);
			const wish = text && named({ ...anchor, text }, width, height);
			return wish ? [{ ...wish, place: anchor.text, text }] : [];
		});
}

/** How warm the front seats are, at their headrests. */
export function seatNotes(anchors: Anchor[], readings: Record<string, Reading>): NoteWish[] {
	return frontSeats.flatMap(({ key, place }): NoteWish[] => {
		const seat = find(anchors, place);
		const reading = readings[key];
		if (!seat || !reading || reading.kind === 'missing' || reading.num === undefined) return [];
		const words = {
			place,
			name: 'Seat',
			text: number(reading.num),
			unit: '°C',
			old: reading.kind === 'old'
		};
		return [{ ...words, ...sized(words), x: seat.x, y: seat.y - 8 }];
	});
}
