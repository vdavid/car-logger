/** When each fault code was there. Nobody asks between two drives, so every edge is a span between two checks. */
import type { CrmCar, ServiceEntry } from './crm';
import { parseFaults, type Fault } from './faultNames';
import type { Drive } from './history';

export interface Episode extends Fault {
	/** The first and the last check that had it. */
	first: number;
	last: number;
	/** The last check before it that didn't. Undefined if there was none. */
	before?: number;
	/** The first one after it that didn't. Undefined while it's there. */
	gone?: number;
	/** Whether the codes were cleared in that gap. Undefined if nobody knows. */
	cleared?: boolean;
}
export interface Clearing {
	/** Some time between these two. */
	after: number;
	by: number;
}

/** Every time that the km since the clearing started over, within a drive or from one to the next. */
export function clearings(drives: Drive[]): Clearing[] {
	const found: Clearing[] = [];
	let last: [at: number, km: number] | undefined;
	for (const { cleared } of drives) {
		if (!cleared) continue;
		if (last && cleared.first[1] < last[1]) found.push({ after: last[0], by: cleared.first[0] });
		for (const [after, by] of cleared.drops) found.push({ after, by });
		last = cleared.last;
	}
	return found;
}

/** Newest first. */
export function episodes(drives: Drive[]): Episode[] {
	const checks = drives.flatMap(({ codes }) => codes).sort((a, b) => a.from - b.from);
	const drops = clearings(drives);
	const readings = drives.flatMap(({ cleared }) =>
		cleared ? [cleared.first[0], cleared.last[0]] : []
	);
	const open = new Map<string, Episode>();
	const all: Episode[] = [];
	let before: number | undefined;
	for (const { from, to, codes } of checks) {
		const faults = parseFaults(codes);
		for (const [code, episode] of open)
			if (!faults.some((fault) => fault.code === code)) {
				episode.gone = from;
				const wasCleared = drops.some(({ after, by }) => by > episode.last && after < from);
				const isKnown =
					readings.some((at) => at <= episode.last) && readings.some((at) => at >= from);
				episode.cleared = wasCleared || (isKnown ? false : undefined);
				open.delete(code);
			}
		for (const fault of faults) {
			const episode = open.get(fault.code);
			if (episode) episode.last = to;
			else {
				const fresh: Episode = { ...fault, first: from, last: to, before };
				open.set(fault.code, fresh);
				all.push(fresh);
			}
		}
		before = to;
	}
	return all.sort((a, b) => b.first - a.first);
}

const holds = (code: string) => new RegExp(`(?<![A-Z0-9])${code}(?![A-Z0-9])`, 'i');
/** Entries that name this very code. Never guessed from words. */
export const entriesAbout = (code: string, car: CrmCar | undefined): ServiceEntry[] =>
	(car?.service ?? []).filter(({ comment }) => holds(code).test(comment ?? ''));

/** Codes that the service log names, and the readings never had. */
export function onlyInLog(car: CrmCar | undefined, known: Episode[]) {
	const codes = new Set(
		(car?.service ?? []).flatMap(({ comment }) =>
			[...(comment ?? '').matchAll(new RegExp(holds('[PBCU][0-3][0-9A-F]{3}'), 'gi'))].map(
				([code]) => code.toUpperCase()
			)
		)
	);
	for (const { code } of known) codes.delete(code);
	return [...codes].map((code) => ({
		fault: parseFaults(code)[0],
		entries: entriesAbout(code, car)
	}));
}

/** The days between which the car had this many km, from the fuel and service logs. */
export function daysAround(
	km: number,
	car: CrmCar | undefined
): { after?: string; before?: string } {
	const known = [...(car?.fuelings ?? []), ...(car?.service ?? [])].flatMap((entry) =>
		entry.km === undefined || entry.kmEstimated ? [] : [{ km: entry.km, on: entry.on }]
	);
	const days = (from: typeof known) => from.map(({ on }) => on).sort();
	const after = days(known.filter((it) => it.km <= km)).at(-1);
	const before = days(known.filter((it) => it.km > km))[0];
	// The logs contradict each other, so they say nothing.
	return after && before && after > before ? {} : { after, before };
}
