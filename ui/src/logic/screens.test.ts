import { describe, expect, it } from 'vitest';
import type { CarState, SignalInfo } from '../bridge';
import type { Anchor } from '../car/labels';
import { beltLine, beltWarning } from './belts';
import { carLine } from './carLine';
import { locksOf, openness } from './doors';
import { partNotes } from './parts';
import { livingCar } from './living';
import { nextMode, parked } from './mode';
import { openNotes, placeNotes, tireNotes } from './places';
import { read } from './reading';
import { columnsOf, rawLine, readingsOf } from './readings';
import { telltalesOf } from './telltales';
import { howOpen, windowsOpen } from './windows';

const now = 1_000_000_000;
type Values = Record<string, number | string>;
const car = (values: Values, age = 0) =>
	({
		now,
		link: { phase: 'live', since: 0 },
		signals: Object.fromEntries(
			Object.entries(values).map(([key, value]) => [
				key,
				{
					...(typeof value === 'number' ? { num: value } : { text: value }),
					ts: now - age,
					tier: 'medium'
				}
			])
		)
	}) as unknown as CarState;
const all = (prefix: string[], value: number | string): Values =>
	Object.fromEntries(prefix.map((key) => [key, value]));
const doors = (value: string) =>
	all(['door_fl', 'door_fr', 'door_rl', 'door_rr', 'tailgate', 'hood'], value);
const panes = (value: number) =>
	all(['window_fl_pct', 'window_fr_pct', 'window_rl_pct', 'window_rr_pct'], value);

describe('windows', () => {
	it('says how far, and nothing about a closed one', () => {
		expect([0, 2, 5, 23, 50, 77, 100].map(howOpen)).toEqual([
			undefined,
			undefined,
			'5% open',
			'23% open',
			'50% open',
			'77% open',
			'open'
		]);
	});
	it('knows only live ones', () => {
		expect(windowsOpen(car({ window_fr_pct: 50 }), now)).toEqual({ 'window-fr': 50 });
		expect(windowsOpen(car({ window_fr_pct: 50 }, 60_000), now)).toEqual({});
	});
});

describe('the line under the car', () => {
	const line = (values: Values, age = 0) => {
		const state = car(values, age);
		return carLine(openness(state, now), windowsOpen(state, now), locksOf(state, now))?.text;
	};
	it('puts doors before windows, and windows before locks', () => {
		const shut = { ...doors('closed'), ...panes(0), locks: 'locked' };
		expect(line({ ...shut, door_rl: 'open' })).toBe('Rear left door open');
		expect(line({ ...shut, window_fr_pct: 50 })).toBe('Passenger window 50% open');
		expect(line({ ...shut, door_rl: 'open', window_fr_pct: 50 })).toBe(
			'Rear left door open, passenger window 50% open'
		);
		expect(line({ ...shut, window_fr_pct: 50, window_fl_pct: 100 })).toBe('Two windows open');
		expect(line({ ...shut, ...panes(100) })).toBe('All windows open');
		expect(line(shut)).toBe('Locked, all closed');
	});
	it('says locked only if no lock says otherwise', () => {
		expect(line({ locks: 'locked', locks_more: 'locked' })).toBe('Locked');
		expect(line({ locks: 'locked', locks_more: 'unlocked' })).toBe('Unlocked');
		expect(line({ locks: 'unlocked', locks_more: 'locked' })).toBe('Unlocked');
		expect(line({ locks_more: 'locked' })).toBeUndefined();
		const state = car({ locks: 'locked', locks_more: 'locked' });
		state.signals.locks_more.ts -= 60_000;
		expect(locksOf(state, now)).toBeUndefined();
	});
	it('claims no more than the car said', () => {
		expect(line({})).toBeUndefined();
		expect(line(doors('closed'))).toBe('All doors closed');
		expect(line({ ...doors('closed'), ...panes(0) })).toBe('All closed');
		expect(line({ ...doors('closed'), window_fl_pct: 0 })).toBe('All doors closed');
		expect(line({ locks: 'unlocked' })).toBe('Unlocked');
		expect(line({ door_fl: 'closed', locks: 'locked' })).toBe('Locked');
		expect(line({ door_fl: 'closed' })).toBe('5 doors unknown');
		expect(line(doors('open'), 60_000)).toBeUndefined();
	});
});

describe('belts', () => {
	const seats = (state: CarState) =>
		livingCar(state, now, nextMode(parked, state, now).driving).seats;
	const warning = (state: CarState) => beltWarning(seats(state));
	const parkedLine = (state: CarState) => beltLine(seats(state))?.text;
	const off = { belt_driver: 'off', belt_passenger: 'off', seat_passenger: 'occupied' };
	it('warns only on the way, and only about someone who is there', () => {
		expect(warning(car({ ...off, speed_kmh: 0, gear: 'P' }))).toBeUndefined();
		expect(warning(car({ ...off, speed_kmh: 0, gear: 'D' }))).toBe('Both front belts are off');
		expect(warning(car({ ...off, belt_driver: 'on', speed_kmh: 9 }))).toBe(
			'Passenger’s belt is off'
		);
		expect(warning(car({ ...off, seat_passenger: 'empty', speed_kmh: 9 }))).toBe(
			'Your belt is off'
		);
		expect(warning(car({ belt_passenger: 'off', speed_kmh: 9 }))).toBeUndefined();
	});
	it('forgets an old belt', () => {
		expect(warning(car({ ...off, speed_kmh: 9 }, 60_000))).toBeUndefined();
		expect(parkedLine(car(off, 60_000))).toBeUndefined();
	});
	it('counts them in the parked car', () => {
		expect(parkedLine(car(off))).toBe('Passenger’s belt is off');
		expect(parkedLine(car({ belt_driver: 'on', belt_2l: 'on', belt_2r: 'off' }))).toBe(
			'2 belts on'
		);
		expect(parkedLine(car({ belt_driver: 'off' }))).toBeUndefined();
		expect(parkedLine(car({}))).toBeUndefined();
	});
});

describe('telltales', () => {
	const lamps = (values: Values, age = 0) =>
		telltalesOf(car(values, age), now).lamps.map(({ lamp }) => lamp);
	it('shows what is on, and keeps the row while the car tells about any lamp', () => {
		expect(telltalesOf(car({}), now)).toEqual({
			known: false,
			left: false,
			right: false,
			lamps: []
		});
		expect(telltalesOf(car({ turn: 'off' }), now)).toMatchObject({ known: true, left: false });
		expect(telltalesOf(car({ turn: 'hazard' }), now)).toMatchObject({ left: true, right: true });
		expect(telltalesOf(car({ turn: 'left' }), now)).toMatchObject({ left: true, right: false });
		expect(lamps({ lights: 'high', fog_rear: 'on', parking_brake: 'on' })).toEqual([
			'low',
			'high',
			'fog-rear',
			'brake'
		]);
		expect(lamps({ lights: 'position', fog_front: 'off' })).toEqual(['position']);
	});
	it('never shows an old one', () => {
		expect(telltalesOf(car({ lights: 'high', turn: 'left' }, 60_000), now)).toMatchObject({
			known: false,
			left: false,
			lamps: []
		});
	});
	it('minds the parking brake on the way', () => {
		const warn = (speed_kmh: number) =>
			telltalesOf(car({ parking_brake: 'on', speed_kmh }), now).lamps[0].warn;
		expect([warn(0), warn(5)]).toEqual([false, true]);
	});
});

describe('notes on the picture', () => {
	const at = (text: string, x: number, y: number): Anchor => ({ text, x, y, side: 1 });
	/** From the front left: the right rear wheel is behind the car. */
	const wheels = [
		at('wheel-fl', 180, 260),
		at('wheel-fr', 70, 240),
		at('wheel-rl', 370, 235),
		at('wheel-rr', 250, 220)
	];
	const tires = Object.fromEntries(
		['fl', 'fr', 'rl', 'rr'].map((wheel) => [
			`tire_${wheel}_bar`,
			{ kind: 'live', num: 2.4, age: 0 } as const
		])
	);
	it('stands under the wheels in sight, and over the roof for a hidden one', () => {
		const notes = placeNotes(tireNotes(wheels, tires), 440, 400, 0);
		expect(notes).toHaveLength(4);
		const above = notes.filter(({ name }) => name);
		expect(above).toMatchObject([{ place: 'wheel-rr', name: 'Rear right', text: '2.4' }]);
		expect(above[0].atY).toBeLessThan(220);
		for (const note of notes) if (!note.name) expect(note.atY).toBeGreaterThan(235);
	});
	it('leaves out a tire nobody knows, and everything without the wheels', () => {
		expect(tireNotes(wheels, { tire_fl_bar: tires.tire_fl_bar })).toHaveLength(1);
		expect(tireNotes([], tires)).toEqual([]);
	});
	it('names only what is open', () => {
		const state = car({ ...doors('closed'), door_rl: 'open', window_fl_pct: 50, window_rl_pct: 0 });
		const anchors = [
			at('door-rl', 300, 200),
			at('door-fl', 200, 200),
			at('window-fl', 200, 150),
			at('window-rl', 300, 150)
		];
		const notes = openNotes(anchors, openness(state, now), windowsOpen(state, now), 440, 400);
		expect(notes.map(({ place, text }) => [place, text])).toEqual([
			['window-fl', '50% open'],
			['door-rl', 'Open']
		]);
	});
	it('puts live temperatures at the parts', () => {
		const get = (age: number) => (key: string) => read(car({ mg2_c: 52.4 }, age), key, now);
		expect(partNotes(get(0))).toEqual({ Motor: '52\u00a0°C' });
		expect(partNotes(get(60_000))).toEqual({});
	});
});

describe('all readings', () => {
	const info: Record<string, SignalInfo> = {
		coolant_c: { name: 'Coolant temperature', unit: '°C', group: 'Engine', request: '7E0 0105' },
		fuel_trim_short_pct: {
			name: 'Short-term fuel trim',
			unit: '%',
			group: 'Engine',
			request: '7E0 0106'
		},
		raw_7e0_2101: {
			name: 'Engine overview, undecoded',
			group: 'Engine',
			request: '7E0 2101',
			raw: true
		},
		mil: { name: 'Check engine light', group: 'Engine', request: '7E0 0101' },
		odd: { name: 'Odd one', group: 'Attic', request: '7FF 2101' },
		cabin_c: { name: 'Cabin temperature', unit: '°C', group: 'Climate', request: '7C4 2121' }
	};
	const state = car({
		coolant_c: 73,
		fuel_trim_short_pct: -3.125,
		mil: 'off',
		raw_7e0_2101: '00A5',
		odd: 1
	});
	it('groups what the car told, and leaves out the rest', () => {
		const found = readingsOf(info, state, now);
		expect(found.map(({ name }) => name)).toEqual(['Engine', 'Other']);
		expect(found[0].rows.map(({ name, value }) => [name, value])).toEqual([
			['Coolant temperature', '73\u00a0°C'],
			['Short-term fuel trim', '−3.13%'],
			['Check engine light', 'Off']
		]);
		expect(found[0].raw).toEqual([{ key: 'raw_7e0_2101', name: 'Engine overview', text: '00A5' }]);
	});
	it('finds by name and by key', () => {
		const keys = (query: string) =>
			readingsOf(info, state, now, query).flatMap(({ rows, raw }) =>
				[...rows, ...raw].map(({ key }) => key)
			);
		expect(keys(' FUEL ')).toEqual(['fuel_trim_short_pct']);
		expect(keys('mil')).toEqual(['mil']);
		expect(keys('7e0')).toEqual(['raw_7e0_2101']);
		expect(keys('nope')).toEqual([]);
	});
	it('says how old a value is, and when it changed', () => {
		const old = car({ coolant_c: 73 }, 3 * 3_600_000);
		old.signals.coolant_c.changed = now - 4 * 3_600_000;
		expect(readingsOf(info, old, now)[0].rows[0]).toMatchObject({
			age: '3 h ago',
			changed: '4 h ago',
			request: '7E0 0105',
			pace: 'At most every 10 seconds'
		});
		expect(readingsOf(info, state, now)[0].rows[0]).toMatchObject({
			age: undefined,
			changed: 'Not seen yet'
		});
	});
	it('splits into two columns, in order', () => {
		const group = (name: string, count: number) => ({
			name,
			rows: Array(count).fill(readingsOf(info, state, now)[0].rows[0]),
			raw: []
		});
		const names = (counts: number[]) =>
			columnsOf(counts.map((count, i) => group(String(i), count))).map((column) =>
				column.map(({ name }) => name)
			);
		expect(names([9, 6, 2, 1])).toEqual([['0'], ['1', '2', '3']]);
		expect(names([4])).toEqual([['0'], []]);
		expect(names([])).toEqual([[], []]);
	});
	it('counts what nobody understands', () => {
		expect(rawLine(12, true)).toBe('12 more answers are stored, not understood yet');
		expect(rawLine(1, false)).toBe('1 answer is stored, not understood yet');
	});
});
