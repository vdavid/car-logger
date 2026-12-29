/**
 * The road signs the car's camera reads. Nobody has compared them with real signs yet, so one shows only once it was heard twice
 * in a row and makes sense, and it goes when the car says so, or a minute after it last did.
 */

import type { CarState } from '../bridge';
import { liveNum, read } from './reading';

/** One value, as often as the car repeated it. Two states with the same `ts` are the same news. */
interface Heard {
	value: string | number;
	ts: number;
	twice: boolean;
}

const keys = [
	'speed_limit_kmh',
	'speed_limit_extra_kmh',
	'speed_limit_extra',
	'road_sign'
] as const;
type Key = (typeof keys)[number];

export interface Signs {
	heard: Partial<Record<Key, Heard>>;
	/** In km/h. */
	limit?: number;
	/** Another limit, which counts in the rain or on a wet road. */
	extra?: { kmh: number; when: 'rain' | 'wet' };
	noOvertaking: boolean;
	/** Clearly faster than the limit. Never while the speed is unknown. */
	over: boolean;
}
export const noSigns: Signs = { heard: {}, noOvertaking: false, over: false };

const shownFor = 60_000;
/** Two edges, so a speed near one of them doesn't make the sign flicker. */
const overBy = { on: 5, off: 3 };

const isLimit = (value: unknown): value is number =>
	typeof value === 'number' && value >= 10 && value <= 130 && value % 10 === 0;

export function nextSigns(before: Signs, car: CarState | null, now: number): Signs {
	if (car?.link.phase !== 'live') return before === noSigns ? before : noSigns;
	const heard: Signs['heard'] = {};
	for (const key of keys) {
		const signal = car.signals[key];
		const value = signal?.num ?? signal?.text;
		if (!signal || value === undefined || now - signal.ts > shownFor) continue;
		const last = before.heard[key];
		heard[key] =
			last?.ts === signal.ts
				? last
				: { value, ts: signal.ts, twice: last !== undefined && last.value === value };
	}
	const sure = (key: Key) => (heard[key]?.twice ? heard[key].value : undefined);

	const main = sure('speed_limit_kmh');
	const limit = isLimit(main) ? main : undefined;
	const [kmh, when] = [sure('speed_limit_extra_kmh'), sure('speed_limit_extra')];
	const extra =
		limit !== undefined && isLimit(kmh) && (when === 'rain' || when === 'wet')
			? { kmh, when: when as 'rain' | 'wet' }
			: undefined;
	const speed = liveNum(read(car, 'speed_kmh', now));
	const margin = before.over && before.limit === limit ? overBy.off : overBy.on;
	return {
		heard,
		limit,
		extra,
		noOvertaking: sure('road_sign') === 'no overtaking',
		over: limit !== undefined && speed !== undefined && speed > limit + margin
	};
}
