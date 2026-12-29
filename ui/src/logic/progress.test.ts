import { describe, expect, it } from 'vitest';
import { guideById } from '../guides';
import { stopsOf } from './guide';
import {
	begun,
	current,
	doneCount,
	nextOpen,
	readProgress,
	resumeAt,
	toggled,
	type Progress
} from './progress';

const now = new Date(2026, 2, 10, 15).getTime();
const kept = (more: Partial<Progress> = {}): Progress => ({
	...begun('oil-change', '2025-03-20', now),
	done: ['level-ground'],
	...more
});

describe('ticks', () => {
	it('stay until the task is done in the CRM', () => {
		expect(kept().since).toBe('2026-03-10');
		expect(current(kept(), 'oil-change', '2025-03-20')).toEqual(kept());
		expect(current(kept(), 'oil-change', '2026-03-10')).toBeUndefined();
		expect(current(kept(), 'oil-change', '2026-03-14')).toBeUndefined();
	});
	it('also reset when it had never been done before', () => {
		const first = kept({ lastOn: undefined });
		expect(current(first, 'oil-change', undefined)).toBe(first);
		expect(current(first, 'oil-change', '2026-03-10')).toBeUndefined();
	});
	it('survive a corrected entry, an older copy, and no copy at all', () => {
		for (const on of ['2025-03-21', '2025-02-01', '2026-03-09', undefined])
			expect(current(kept(), 'oil-change', on), on).toBeDefined();
	});
	it('survive a second go on the day it was done', () => {
		const again = kept({ lastOn: '2026-03-10' });
		expect(current(again, 'oil-change', '2026-03-10')).toBe(again);
	});
	it('belong to one guide', () => expect(current(kept(), 'oil-level', undefined)).toBeUndefined());
	it('come and go', () => {
		expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
		expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
		expect(toggled(['a'], 'a', true)).toEqual(['a']);
	});
});

describe('going on', () => {
	const stops = stopsOf(guideById('oil-level')!);
	const keys = stops.map(({ key }) => key);
	it('starts at the first step', () => {
		expect(resumeAt(stops, undefined)).toBe(0);
	});
	it('comes back to the step that was open, or the next one that is', () => {
		expect(resumeAt(stops, kept({ done: [keys[0]], at: keys[3] }))).toBe(3);
		expect(resumeAt(stops, kept({ done: [keys[0], keys[3]], at: keys[3] }))).toBe(4);
		expect(resumeAt(stops, kept({ done: keys.slice(2), at: keys.at(-1) }))).toBe(0);
		expect(resumeAt(stops, kept({ done: [keys[0]], at: 'gone' }))).toBe(1);
		expect(resumeAt(stops, kept({ done: keys }))).toBe(0);
	});
	it('finds what is still open, and counts only steps that exist', () => {
		expect(nextOpen(stops, [keys[1]], 0)).toBe(2);
		expect(nextOpen(stops, keys)).toBeUndefined();
		expect(doneCount(stops, kept({ done: [keys[0], 'gone'] }))).toBe(1);
	});
});

it('reads what the phone kept, and forgets what is damaged', () => {
	const good = kept({ at: 'drip', packed: ['tools/Rags'] });
	expect(readProgress(JSON.parse(JSON.stringify({ '7': good })))).toEqual({ '7': good });
	expect(readProgress({ a: null, b: 5, c: { guide: 'x' } })).toEqual({});
	expect(readProgress({ a: { guide: 'x', since: 'y', done: [1, 'b'] } }).a.done).toEqual(['b']);
	for (const odd of [undefined, null, 'text']) expect(readProgress(odd)).toEqual({});
});
