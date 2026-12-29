import { describe, expect, it } from 'vitest';
import type { CarState, Phase } from '../bridge';
import { nextSigns, noSigns, type Signs } from './signs';

const start = 1_000_000_000;
type Values = Record<string, number | string>;
/** `heardAt` is when the camera's values came. The speed is always fresh. */
const car = (values: Values, heardAt: number, now: number, phase: Phase = 'live') =>
	({
		now,
		link: { phase, since: 0 },
		signals: Object.fromEntries(
			Object.entries(values).map(([key, value]) => [
				key,
				{
					...(typeof value === 'number' ? { num: value } : { text: value }),
					ts: key === 'speed_kmh' ? now : heardAt,
					tier: key === 'speed_kmh' ? 'fast' : 'slow'
				}
			])
		)
	}) as unknown as CarState;
/** One hearing after another, ten seconds apart. */
const after = (...hearings: Values[]) =>
	hearings.reduce<Signs>((signs, values, i) => {
		const now = start + i * 10_000;
		return nextSigns(signs, car(values, now, now), now);
	}, noSigns);
const limit = (kmh: number | string, more: Values = {}) => ({ speed_limit_kmh: kmh, ...more });

describe('road signs', () => {
	it('shows a limit from the second time on', () => {
		expect(after(limit(70)).limit).toBeUndefined();
		expect(after(limit(70), limit(70)).limit).toBe(70);
		expect(after(limit(70), limit(50)).limit).toBeUndefined();
		expect(after(limit(70), limit(70), limit(50)).limit).toBeUndefined();
	});
	it('counts one hearing once, however often the state comes', () => {
		const once = car(limit(70), start, start);
		expect(nextSigns(nextSigns(noSigns, once, start), once, start + 200).limit).toBeUndefined();
	});
	it('believes only limits that exist', () => {
		for (const odd of [0, 5, 65, 140, 199, 'none', 'unknown'])
			expect(after(limit(odd), limit(odd)).limit).toBeUndefined();
		expect(after(limit(130), limit(130)).limit).toBe(130);
	});
	it('goes when the car says so, after a minute without news, and with the link', () => {
		expect(after(limit(70), limit(70), limit('none')).limit).toBeUndefined();
		const shown = after(limit(70), limit(70));
		const at = start + 10_000;
		const later = (ms: number, phase?: Phase) =>
			nextSigns(shown, car(limit(70), at, at + ms, phase), at + ms).limit;
		expect(later(59_000)).toBe(70);
		expect(later(61_000)).toBeUndefined();
		expect(later(1_000, 'connecting')).toBeUndefined();
	});
	it('takes the speed to be over only by more than five, and lets go below three', () => {
		const at = (signs: Signs, speed_kmh: number) =>
			nextSigns(
				signs,
				car(limit(70, { speed_kmh }), start + 10_000, start + 11_000),
				start + 11_000
			);
		const shown = after(limit(70), limit(70));
		expect([70, 75, 76].map((speed) => at(shown, speed).over)).toEqual([false, false, true]);
		const over = at(shown, 76);
		expect([74, 73].map((speed) => at(over, speed).over)).toEqual([true, false]);
		expect(shown.over).toBe(false);
	});
	it('shows a limit for rain only with its number, and next to the usual one', () => {
		const rain = { speed_limit_extra_kmh: 80, speed_limit_extra: 'rain' };
		expect(after(limit(120, rain), limit(120, rain)).extra).toEqual({ kmh: 80, when: 'rain' });
		const plate = { speed_limit_extra_kmh: 'none', speed_limit_extra: 'rain' };
		expect(after(limit(120, plate), limit(120, plate)).extra).toBeUndefined();
		const other = { ...rain, speed_limit_extra: 'other' };
		expect(after(limit(120, other), limit(120, other)).extra).toBeUndefined();
		expect(after(limit('none', rain), limit('none', rain)).extra).toBeUndefined();
	});
	it('knows no overtaking, with and without a limit', () => {
		const sign = { road_sign: 'no overtaking' };
		expect(after(sign).noOvertaking).toBe(false);
		expect(after(sign, sign).noOvertaking).toBe(true);
		expect(after(sign, sign, { road_sign: 'end of no overtaking' }).noOvertaking).toBe(false);
	});
});
