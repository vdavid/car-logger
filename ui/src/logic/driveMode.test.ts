import { expect, it } from 'vitest';
import type { CarState, Signal } from '../bridge';
import { modesOf } from './driveMode';

const now = 1_798_473_600_000;
const words = (values: Record<string, string | number>, age = 0) => {
	const signals = Object.fromEntries(
		Object.entries(values).map(([key, value]): [string, Signal] => [
			key,
			{
				...(typeof value === 'number' ? { num: value } : { text: value }),
				ts: now - age,
				tier: 'medium'
			}
		])
	);
	const state = { now, link: { phase: 'live', since: now }, signals } as CarState;
	return modesOf(state, now).map(({ word }) => word);
};

it('has no word for normal mode, or for what the car doesn’t tell', () => {
	expect(words({ drive_mode: 'normal', ev_mode: 0 })).toEqual([]);
	expect(words({})).toEqual([]);
	expect(words({ drive_mode: 'snow', ev_mode: 'maybe' })).toEqual([]);
	expect(modesOf(null, now)).toEqual([]);
});
it('shows EV together with either of the others', () => {
	expect(words({ drive_mode: 'eco', ev_mode: 1 })).toEqual(['ECO', 'EV']);
	expect(words({ drive_mode: 'power', ev_mode: 'on' })).toEqual(['PWR', 'EV']);
	expect(words({ ev_mode: 'true' })).toEqual(['EV']);
});
it('forgets an old one: the car may have left it since', () => {
	expect(words({ drive_mode: 'eco', ev_mode: 1 }, 31_000)).toEqual([]);
});
