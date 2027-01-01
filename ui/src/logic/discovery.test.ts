import { expect, test } from 'vitest';
import type { DiscoveryItem } from '../bridge';
import { command, found, freeTask, mark, nextTask, status, tasks, whyOff } from './discovery';

const item: DiscoveryItem = {
	id: 'hood',
	title: '',
	step: 0,
	phase: 'waiting',
	wide: false,
	answered: 1,
	of: 4,
	unanswered: 0,
	seconds: 2,
	results: []
};

test('every item has an id of its own, and a step to do', () => {
	expect(new Set(tasks.map(({ id }) => id)).size).toBe(tasks.length);
	for (const { steps } of tasks) expect(steps.length).toBeGreaterThan(1);
	// The phone takes no more.
	for (const { steps } of tasks) expect(steps.length).toBeLessThanOrEqual(12);
});

test('the front doors and the driver’s belt come first', () => {
	expect(tasks.slice(0, 3).map(({ id }) => id)).toEqual([
		'door-driver',
		'belt-driver',
		'door-passenger'
	]);
});

test('the private list names only items that are here', () => {
	const ids = tasks.map(({ id }) => id);
	// Empty where it's missing, like on a fresh clone.
	const files = import.meta.glob<{ items: object; search: object }>(
		'../../../catalog/private/discovery.json',
		{ eager: true, import: 'default' }
	);
	for (const { items, search } of Object.values(files))
		for (const id of [...Object.keys(items), ...Object.keys(search)])
			if (id !== 'default') expect(ids).toContain(id);
});

test('the next one is the first without a tick, also from the top', () => {
	expect(nextTask(undefined, {})?.id).toBe('door-driver');
	expect(nextTask('door-driver', { 'belt-driver': 'skipped' })?.id).toBe('door-passenger');
	expect(nextTask('hood', { 'door-driver': 'changed' })?.id).toBe('belt-driver');
	expect(nextTask('hood', Object.fromEntries(tasks.map(({ id }) => [id, 'changed'])))).toBe(
		undefined
	);
});

test('a tick says found only if that settled it', () => {
	const words = (id: string, tick?: 'changed' | 'nothing' | 'skipped') =>
		mark(
			tasks.find((task) => task.id === id)!,
			tick
		)?.words;
	expect(words('window-rl', 'changed')).toBe('Found');
	expect(words('hood', 'nothing')).toBe('Nothing changed');
	expect(words('mode-ev', 'changed')).toMatch(/^Still open\. /);
	expect(words('hazard', 'nothing')).toMatch(/^Still open\. /);
	expect(words('hazard', 'skipped')).toBe('Skipped');
	expect(words('hazard')).toBeUndefined();
});

test('what it says while it works', () => {
	expect(status(item, 0)).toBe('Getting ready, 1 of 4 done.');
	expect(status({ ...item, wide: true, seconds: 95 }, 0)).toBe(
		'Looking at everything first, about 2 min. 1 of 4 done.'
	);
	expect(status({ ...item, phase: 'timing', until: 3000 }, 900)).toBe('3');
	expect(status({ ...item, phase: 'timing', until: 3000 }, 3100)).toContain('Leave it');
	expect(found(0)).toBe('Nothing changed');
	expect(found(1)).toBe('One value changed');
	expect(whyOff('left')).toBe(undefined);
	expect(whyOff('idle')).toContain('20 minutes');
});

test('the phone gets a title only for what David typed', () => {
	expect(JSON.parse(command(tasks[0], false))).toEqual({
		id: 'door-driver',
		title: '',
		steps: 2,
		ms: 3000,
		wide: false
	});
	expect(JSON.parse(command(freeTask('Horn'), true)).title).toBe('Horn');
});
