/** How far David is in a guide. The phone keeps it (`GuideTicks.kt`), and only this decides what it means. */

import type { Stop } from './guide';
import { isoDay } from './trips';

/** Kept per maintenance item, so the two wheel swaps don't share their ticks. */
export interface Progress {
	guide: string;
	/** The item's `last.on` in the CRM back then. */
	lastOn?: string;
	/** The day it was begun, YYYY-MM-DD. */
	since: string;
	/** Steps, by their `key`. */
	done: string[];
	/** Parts and tools that are there, by `thingKey`. */
	packed: string[];
	/** The step that was open last. */
	at?: string;
}

const texts = (value: unknown) =>
	Array.isArray(value) ? value.filter((it): it is string => typeof it === 'string') : [];
/** From the phone. Whatever can't be read counts as never begun. */
export function readProgress(value: unknown): Record<string, Progress> {
	if (typeof value !== 'object' || value === null) return {};
	return Object.fromEntries(
		Object.entries(value).flatMap(([id, it]: [string, Record<string, unknown> | null]) => {
			if (typeof it?.guide !== 'string' || typeof it.since !== 'string') return [];
			const text = (key: string) => (typeof it[key] === 'string' ? it[key] : undefined);
			const progress: Progress = {
				guide: it.guide,
				lastOn: text('lastOn'),
				since: it.since,
				done: texts(it.done),
				packed: texts(it.packed),
				at: text('at')
			};
			return [[id, progress]];
		})
	);
}

/**
 * What still counts. The ticks are over once the CRM has a newer day for the task than it had back then, and that day isn't
 * before they were begun. So correcting an old entry, or getting an older copy of the CRM, takes nothing away.
 */
export function current(
	kept: Progress | undefined,
	guide: string,
	lastOn: string | undefined
): Progress | undefined {
	if (kept?.guide !== guide) return undefined;
	const doneSince = !!lastOn && lastOn > (kept.lastOn ?? '') && lastOn >= kept.since;
	return doneSince ? undefined : kept;
}

export const begun = (guide: string, lastOn: string | undefined, now: number): Progress => ({
	guide,
	lastOn,
	since: isoDay(new Date(now)),
	done: [],
	packed: []
});

export const toggled = (list: string[], key: string, on = !list.includes(key)) =>
	on ? [...list.filter((it) => it !== key), key] : list.filter((it) => it !== key);

/** Ticks for steps that are gone don't count. */
export const doneCount = (stops: Stop[], progress: Progress | undefined) =>
	stops.filter(({ key }) => progress?.done.includes(key)).length;

/** The next open step after `from`, then any before it. Undefined when all are done. */
export function nextOpen(stops: Stop[], done: string[], from = -1): number | undefined {
	const open = stops.flatMap(({ key }, index) => (done.includes(key) ? [] : index));
	return open.find((index) => index > from) ?? open[0];
}

/** Where Continue goes: the step that was open, unless it's done by now. */
export function resumeAt(stops: Stop[], progress: Progress | undefined): number {
	const at = stops.findIndex(({ key }) => key === progress?.at);
	const done = progress?.done ?? [];
	return at >= 0 && !done.includes(stops[at].key) ? at : (nextOpen(stops, done, at) ?? 0);
}
