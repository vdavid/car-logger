/** A guide as the screens walk through it: one flat row of steps, each with its whole picture. The format is in `guides/types.ts`. */

import type { IconName } from './icons';
import type { PartName } from '../guides/parts';
import { sources, type SourceId } from '../guides/sources';
import {
	isRound,
	type Cite,
	type Guide,
	type Opening,
	type Side,
	type Step,
	type Thing,
	type View,
	type Warning
} from '../guides/types';

/**
 * Where a turn of a round is, seen from the place its steps describe: a round's views show the front left wheel, the left
 * brake, the driver's wiper, or the first cylinder.
 */
export interface Turn {
	/** The other side of the car. */
	x: boolean;
	/** The other end. */
	z: boolean;
	/** Counted from the car's right. */
	cylinder?: number;
}
export interface Picture {
	view: View;
	turn: Turn;
}
/** One step in the row. In a round, there's one for each turn. */
export interface Stop {
	/** What its tick is kept by: `plug-out`, or `corners/fr/wheel-off`. */
	key: string;
	step: Step;
	section: string;
	/** “Front left”, in a round. */
	turn?: string;
	picture: Picture;
}

const here: Turn = { x: false, z: false };
/** By the turn's id in the data. An id that isn't here has the picture as it is. */
const turns: Record<string, Partial<Turn>> = {
	fr: { x: true },
	rl: { z: true },
	rr: { x: true, z: true },
	right: { x: true },
	passenger: { x: true },
	'1': { cylinder: 1 },
	'2': { cylinder: 2 },
	'3': { cylinder: 3 },
	'4': { cylinder: 4 }
};

const swap = (name: string, a: string, b: string) =>
	name.replace(new RegExp(`${a}|${b}`), (it) => (it === a ? b : a));
/** `wheel-fl` seen from the rear right corner is `wheel-rr`, and `wheel-rr` is `wheel-fl`. */
function movedPart(name: PartName, { x, z }: Turn): PartName {
	const corner = name.match(/^(.+-)([fr])([lr])$/);
	if (corner) {
		const [, what, end, side] = corner;
		return `${what}${z ? swap(end, 'f', 'r') : end}${x ? swap(side, 'l', 'r') : side}` as PartName;
	}
	if (name.startsWith('wiper-') && name !== 'wiper-motor' && x)
		return swap(name, 'left', 'right') as PartName;
	if (z && /^brake-(disc|caliper|pads)-/.test(name)) return swap(name, 'front', 'rear') as PartName;
	return name;
}
function movedSide(side: Side, { x, z }: Turn): Side {
	if (side === 'bay' || side === 'boot' || side === 'cabin' || side === 'top') return side;
	const across = x ? swap(side, 'left', 'right') : side;
	return (z ? swap(across, 'front', 'rear') : across) as Side;
}
function moved(view: View, turn: Turn): View {
	if (!turn.x && !turn.z) return view;
	const part = (name: PartName) => movedPart(name, turn);
	const parts = (names?: PartName[]) => names?.map(part);
	return {
		...view,
		camera: movedSide(view.camera, turn),
		near: view.near && part(view.near),
		highlight: parts(view.highlight),
		show: parts(view.show),
		ghost: parts(view.ghost),
		off: parts(view.off),
		open: view.open?.map((it) => movedPart(it as PartName, turn) as Opening),
		move: view.move && { ...view.move, part: part(view.move.part) }
	};
}

/** A step without a view keeps the last picture, without its arrow: that movement is over. */
export function stopsOf(guide: Guide): Stop[] {
	let last: Picture = { view: { camera: 'front-left' }, turn: here };
	const stop = (key: string, step: Step, section: string, name?: string, turn = here): Stop => {
		last = step.view
			? { view: moved(step.view, turn), turn }
			: { ...last, view: { ...last.view, move: undefined } };
		return { key, step, section, turn: name, picture: last };
	};
	return guide.sections.flatMap(({ title, steps }) =>
		steps.flatMap((it) =>
			isRound(it)
				? it.each.flatMap(({ id, name }) =>
						it.steps.map((step) =>
							stop(`${it.id}/${id}/${step.id}`, step, title, name, { ...here, ...turns[id] })
						)
					)
				: stop(it.id, it, title)
		)
	);
}

export interface Group {
	title: string;
	turn?: string;
	stops: { stop: Stop; index: number }[];
}
/** For the list of all steps: a heading for each section, and for each turn in it. */
export function groupsOf(stops: Stop[]): Group[] {
	const groups: Group[] = [];
	stops.forEach((stop, index) => {
		const last = groups.at(-1);
		if (last?.title === stop.section && last.turn === stop.turn) last.stops.push({ stop, index });
		else groups.push({ title: stop.section, turn: stop.turn, stops: [{ stop, index }] });
	});
	return groups;
}

export interface List {
	title: string;
	id: string;
	icon: IconName;
	things: Thing[];
}
/** Everything to tick off besides the steps. A shop's lists too. */
export function listsOf(guide: Guide): List[] {
	return [
		{ title: 'Ask for', id: 'ask', icon: 'list-check' as const, things: guide.lists?.ask ?? [] },
		{
			title: 'Check afterwards',
			id: 'check',
			icon: 'list-check' as const,
			things: guide.lists?.check ?? []
		},
		{ title: 'Bring', id: 'bring', icon: 'list-check' as const, things: guide.lists?.bring ?? [] },
		{ title: 'Parts', id: 'parts', icon: 'shopping-cart' as const, things: guide.parts },
		{ title: 'Tools', id: 'tools', icon: 'tools' as const, things: guide.tools }
	].filter(({ things }) => things.length);
}
export const thingKey = (list: string, { name }: Thing) => `${list}/${name}`;

/** The dangers first. */
export const byDanger = (warnings: Warning[]) =>
	warnings.toSorted((a, b) => Number(b.level === 'danger') - Number(a.level === 'danger'));

/** They're our own estimates, so they say “about”. */
export function minutesText([from, to]: [number, number]): string {
	const hours = (minutes: number) => String(Math.round(minutes / 30) / 2).replace('.5', '½');
	if (from >= 60) return `About ${hours(from)}–${hours(to)} hours`;
	return `About ${from}–${to} min`;
}
export const levelText = { light: 'Light', medium: 'Medium', hard: 'Hard' } as const;

export interface SourceLine {
	id: SourceId;
	title: string;
	url?: string;
	pages: number[];
}
/** What a guide cites, in the order of `sources`, with the manual's pages. */
export function sourcesOf(guide: Guide): SourceLine[] {
	const cites: Cite[] = [
		...(guide.every?.source ?? []),
		...guide.warnings.flatMap(({ source }) => source ?? []),
		...listsOf(guide).flatMap(({ things }) => things.flatMap(({ source }) => source ?? [])),
		...stopsOf(guide).flatMap(({ step }) => [...(step.source ?? []), ...(step.warn?.source ?? [])])
	];
	return (Object.keys(sources) as SourceId[]).flatMap((id) => {
		const mine = cites.filter((cite) => cite === id || cite.startsWith(`${id}#`));
		if (!mine.length) return [];
		const pages = mine.flatMap((cite) => (cite.includes('#') ? Number(cite.split('#')[1]) : []));
		const { title, url } = sources[id];
		return { id, title, url, pages: [...new Set(pages)].sort((a, b) => a - b) };
	});
}

/** Nobody has seen the two middle jack points on this car yet, and a jack at the wrong place breaks it, or worse. */
const checkJackPoint: Warning = {
	level: 'danger',
	text: 'The jack point’s place here is approximate. Compare it with the picture in the owner’s manual before you lift.'
};
/** What a step warns of, above its action. */
export function cautionsOf({ step, picture }: Stop): Warning[] {
	const lifts =
		step.view?.move?.way === 'up' &&
		/^jack-point-(front|rear)$/.test(picture.view.move?.part ?? '');
	return [...(lifts ? [checkJackPoint] : []), ...(step.warn ? [step.warn] : [])];
}
