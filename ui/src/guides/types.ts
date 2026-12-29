/** What a guide is made of. The why, and what the screens do with it: docs/specs/guides.md. */

import type { PartName } from './parts';
import type { SourceId } from './sources';

/** A source, or a page of the owner's manual: `om-eu#381`. */
export type Cite = SourceId | `om-eu#${number}`;

export type Side =
	| 'front'
	| 'front-left'
	| 'front-right'
	| 'left'
	| 'right'
	| 'rear'
	| 'rear-left'
	| 'rear-right'
	| 'top'
	/** From above the bumper, down into the open engine bay. */
	| 'bay'
	| 'under-front'
	| 'under-rear'
	| 'cabin'
	/** From behind, into the open boot. */
	| 'boot';

/** What moves or stands open on the car. A wheel or a cover that's gone belongs in `off`. */
export type Opening =
	| 'hood'
	| 'tailgate'
	| 'door-fl'
	| 'door-fr'
	| 'door-rl'
	| 'door-rr'
	| 'glove-box'
	| 'load-floor'
	| 'seats-row2-folded'
	| 'seats-row3-folded';

/** Left, right, forward, and back are the car's own. */
export type Way =
	| 'up'
	| 'down'
	| 'forward'
	| 'back'
	| 'left'
	| 'right'
	/** Away from where it's fitted, and back to it. */
	| 'out'
	| 'in'
	| 'loosen'
	| 'tighten';

/** The 3D car for one step. It's whole by itself: nothing carries over from the step before. */
export interface View {
	camera: Side;
	/** What fills the picture. Without it, the whole car does. */
	near?: PartName;
	/** What this step is about, lit up and named. */
	highlight?: PartName[];
	/** Also drawn, but quiet. */
	show?: PartName[];
	/** See-through, because it's in the way. */
	ghost?: PartName[];
	/** Taken off by now. */
	off?: PartName[];
	open?: Opening[];
	/** The front, the rear, or all of the car stands on stands. */
	raised?: 'front' | 'rear' | 'all';
	move?: { part: PartName; way: Way };
}

export interface Warning {
	/** `danger` can hurt or kill someone. `care` can break something. */
	level: 'danger' | 'care';
	text: string;
	source?: Cite[];
}

export interface Step {
	/** Unique in its guide, and it never changes: the ticks are kept by it. */
	id: string;
	/** One action, in one or two short sentences. */
	do: string;
	detail?: string;
	torque?: { nm: number; what: string };
	/** For a check: what it should look like, and what to do if it doesn't. */
	expect?: { good: string; otherwise?: string };
	warn?: Warning;
	view?: View;
	source?: Cite[];
	/** Another guide that this step may lead to. */
	guide?: string;
}

/** Steps to go through as a whole for each of these, before the next one: one wheel, then the next. */
export interface Round {
	id: string;
	each: { id: string; name: string }[];
	steps: Step[];
}

export interface Section {
	title: string;
	steps: (Step | Round)[];
}

export interface Thing {
	name: string;
	/** Size, amount, type, or part number. */
	spec?: string;
	source?: Cite[];
	optional?: boolean;
}

export interface Guide {
	id: string;
	title: string;
	/** The CRM's names for it, the current one first. Case, spaces, and kinds of dashes don't matter. */
	items: string[];
	/** `shop`: someone else does it, and there are lists instead of steps. */
	kind: 'job' | 'check' | 'shop';
	/** What it is and what it's good for. */
	what: string;
	/** From and to, for someone who has done it once. Estimates of ours, from no source. */
	minutes?: [number, number];
	level?: 'light' | 'medium' | 'hard';
	warnings: Warning[];
	parts: Thing[];
	tools: Thing[];
	sections: Section[];
	/** Only for `shop`. */
	lists?: { ask?: Thing[]; check?: Thing[]; bring?: Thing[] };
	/** How often, if a source for this car says so. */
	every?: { text: string; source: Cite[] };
	/** What no good source told, and where to find it. The page says it openly. */
	lookUp?: string[];
}

export const isRound = (step: Step | Round): step is Round => 'each' in step;
