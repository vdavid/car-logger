/**
 * The last half minute of the battery's power, for Drive's display. Only what was measured: one moment per reading, nothing
 * for the time without one.
 */
import type { Energy, EnergyWords } from './energy';
import { barShare } from './power';
import { liveFor } from './reading';

export interface Moment {
	/** When it was measured. */
	at: number;
	/** How far from the middle, -1 to 1. Positive leaves the battery. */
	share: number;
	engine: boolean;
}

export const traceMs = 30_000;
/** Two readings further apart than this have an unknown time between them. */
const gapMs = liveFor.fast;

export function momentOf(
	energy: Energy,
	power: EnergyWords,
	at: number | undefined
): Moment | undefined {
	if (at === undefined || energy.state === 'unknown' || power.kw === undefined) return undefined;
	const share = power.battery === 'rest' ? 0 : barShare(power.kw);
	return { at, share: power.battery === 'in' ? -share : share, engine: energy.engine };
}

/** The same list when nothing changed, so nothing redraws. */
export function remember(trace: Moment[], moment: Moment | undefined, now: number): Moment[] {
	const last = trace.at(-1);
	const setBack = !!last && last.at > now + 1000;
	const kept = setBack ? [] : trace;
	const news = moment && (setBack || !last || moment.at > last.at) ? [moment] : [];
	// The newest one from before the edge stays, for the line that comes in from there.
	const inside = kept.findIndex(({ at }) => at > now - traceMs);
	const old = inside < 0 ? kept.length : Math.max(0, inside - 1);
	return news.length || old || setBack ? [...kept.slice(old), ...news] : trace;
}

/** The trace without its silences. */
export function runs(trace: Moment[]): Moment[][] {
	const all: Moment[][] = [];
	trace.forEach((moment, i) => {
		if (i && moment.at - trace[i - 1].at <= gapMs) all.at(-1)!.push(moment);
		else all.push([moment]);
	});
	return all;
}

const peakHoldMs = 3000;
/** Per second, in shares of the bar. */
const peakSinks = 0.025;

/** The highest power of late on one side, 0 to 1. It stays for a moment, then sinks. */
export function peak(trace: Moment[], side: 'out' | 'in', now: number): number {
	const sign = side === 'out' ? 1 : -1;
	return trace.reduce((highest, { at, share }) => {
		const sunk = (Math.max(0, now - at - peakHoldMs) / 1000) * peakSinks;
		return Math.max(highest, share * sign - sunk);
	}, 0);
}

/** Whether light runs along the bar. What the battery gives a standing car is shown at rest. */
export const moves = (energy: Energy) => energy.battery !== 'rest' && energy.state !== 'standing';

const freshMs = 2500;
/** 1 for a value on time, down to 0 when it stops being live. */
export const freshness = (age: number) =>
	Math.min(1, Math.max(0, (liveFor.fast - age) / (liveFor.fast - freshMs)));

/** Whether the trace looks the same as it goes down. */
export function isStill(trace: Moment[], now: number): boolean {
	const [first] = trace;
	if (!first) return true;
	const same = trace.every(({ share, engine }) => share === first.share && engine === first.engine);
	const empty = first.share === 0 && !first.engine;
	return same && (empty || (first.at <= now - traceMs && runs(trace).length === 1));
}
