import { describe, expect, it } from 'vitest';
import type { CarState, Phase, Signal } from '../bridge';
import { doorsLine, openness } from './doors';
import { ago, dash, faults, number, numberOr, odometer, tripKm, upload } from './format';
import { lostFor, nextMode, parked, stillFor } from './mode';
import { barShare, engineOn, packVolts, powerFlow } from './power';
import { clock, liveFor, read, shownFor, type Reading } from './reading';
import { autoStartLine, screenFor } from './screen';

const now = 1_798_473_600_000;
const state = (signals: Record<string, Signal> = {}, phase: Phase = 'live'): CarState => ({
	now,
	link: { phase, since: now },
	signals,
	upload: { pending: 0 },
	app: { version: '0.4.0', built: '2026-12-28' },
	settings: { keepScreenOn: true, learnDoors: true }
});
const live = (value: number | string): Reading => ({
	kind: 'live',
	age: 0,
	...(typeof value === 'number' ? { num: value } : { text: value })
});
const missing: Reading = { kind: 'missing' };

describe('staleness', () => {
	it('gives each tier its own patience', () => {
		for (const tier of ['fast', 'medium', 'slow', 'once'] as const) {
			const at = (age: number) =>
				read(state({ x: { num: 1, ts: now - age, tier } }), 'x', now).kind;
			expect(at(liveFor[tier])).toBe('live');
			expect(at(liveFor[tier] + 1)).toBe('old');
			if (shownFor[tier] < Infinity) expect(at(shownFor[tier] + 1)).toBe('missing');
		}
	});
	it('keeps an old odometer, with its age', () => {
		const week = 7 * 86_400_000;
		const odo = { num: 380_123, ts: now - week, tier: 'once' } as const;
		expect(read(state({ odometer_km: odo }), 'odometer_km', now)).toMatchObject({
			kind: 'old',
			num: 380_123,
			age: week
		});
	});
	it('calls nothing live without a live link', () => {
		const signals = { x: { num: 0, ts: now, tier: 'fast' } } as const;
		expect(read(state(signals, 'connecting'), 'x', now).kind).toBe('old');
	});
	it('takes a missing, empty, or broken value as missing, and zero as a value', () => {
		expect(read(null, 'x', now).kind).toBe('missing');
		expect(read(state(), 'x', now).kind).toBe('missing');
		expect(read(state({ x: { ts: now, tier: 'fast' } }), 'x', now).kind).toBe('missing');
		expect(read(state({ x: { num: NaN, ts: now, tier: 'fast' } }), 'x', now).kind).toBe('missing');
		expect(read(state({ x: { num: 0, ts: now, tier: 'fast' } }), 'x', now).kind).toBe('live');
	});
	it('keeps the clock going when the app goes quiet, and never turns it back', () => {
		expect(clock(state(), 1000, 9000)).toBe(now + 8000);
		expect(clock(state(), 9000, 1000)).toBe(now);
	});
});

describe('formatting', () => {
	it('groups with a thin space', () => {
		expect(number(380_123)).toBe('380\u2009123');
		expect(number(1_234_567)).toBe('1\u2009234\u2009567');
		expect(number(999)).toBe('999');
		expect(number(14.04, 1)).toBe('14.0');
		expect(number(-4)).toBe('−4');
		expect(number(-0.2)).toBe('0');
	});
	it('never rounds the odometer up', () => {
		expect(odometer(380_123.9)).toBe('380\u2009123');
	});
	it('shows a dash for what is missing', () => {
		expect(numberOr(missing)).toBe(dash);
		expect(numberOr(live(0))).toBe('0');
	});
	it('says ages in plain words', () => {
		expect(ago(400)).toBe('just now');
		expect(ago(12_000)).toBe('12 s ago');
		expect(ago(60_000)).toBe('1 min ago');
		expect(ago(3 * 3_600_000)).toBe('3 h ago');
		expect(ago(49 * 3_600_000)).toBe('2 days ago');
	});
	it('describes the upload', () => {
		expect(upload({ pending: 0 }, now)).toEqual({
			main: 'Nothing to send yet',
			note: undefined
		});
		expect(upload({ pending: 1 }, now).main).toBe('1 reading waiting');
		expect(upload({ pending: 48_210, lastSuccess: now - 3_600_000 }, now)).toEqual({
			main: '48\u2009210 readings waiting',
			note: 'last sent 1 h ago'
		});
	});
	it('never says there are no faults without knowing', () => {
		expect(faults(missing, missing).text).toBe(dash);
		expect(faults(live('off'), missing).text).toBe(dash);
		expect(faults(live('off'), live(0))).toMatchObject({ text: 'None', bad: false });
		expect(faults(live('on'), missing)).toMatchObject({ text: 'Engine light on', bad: true });
		expect(faults(live('on'), live(2)).text).toBe('Engine light on, 2 fault codes');
		expect(faults(live('off'), live(1))).toMatchObject({ text: '1 fault code', bad: true });
	});
	it('counts the trip from its start', () => {
		expect(tripKm(100, live(123))).toBe(23);
		expect(tripKm(undefined, live(123))).toBeUndefined();
		expect(tripKm(100, missing)).toBeUndefined();
	});
});

describe('power flow', () => {
	const flow = (amps: Reading, rpm: Reading, speed: Reading) => powerFlow(amps, rpm, speed, 200);
	it('takes a positive current as leaving the battery', () => {
		expect(flow(live(50), live(0), live(40))).toMatchObject({
			direction: 'out',
			text: 'Driving on battery'
		});
		expect(flow(live(50), live(2000), live(90)).text).toBe('Engine and battery drive');
		expect(flow(live(5), live(0), live(0)).text).toBe('Battery in use');
	});
	it('tells braking from the engine charging', () => {
		expect(flow(live(-40), live(0), live(50))).toMatchObject({
			direction: 'in',
			text: 'Braking charges battery'
		});
		expect(flow(live(-20), live(1300), live(0)).text).toBe('Engine charges battery');
		expect(flow(live(-20), missing, live(50)).text).toBe('Battery charging');
	});
	it('rests around zero, and is unknown without a live current', () => {
		expect(flow(live(1), live(0), live(0)).direction).toBe('rest');
		expect(flow(missing, live(0), live(0)).direction).toBe('unknown');
		expect(flow({ kind: 'old', num: 50, age: 9000 }, live(0), live(0)).direction).toBe('unknown');
	});
	it('estimates kilowatts and stops the bar at its end', () => {
		expect(flow(live(-50), live(0), live(50)).kw).toBeCloseTo(10);
		expect(barShare(15)).toBe(0.5);
		expect(barShare(80)).toBe(1);
	});
	it('adds up the blocks, and falls back to the nominal voltage', () => {
		expect(packVolts(live(25.57), live(25.77), live(8))).toBeCloseTo(205.36);
		expect(packVolts(live(25.57), live(25.77), missing)).toBeCloseTo(201.6);
	});
	it('does not guess about the engine', () => {
		expect(engineOn(live(0))).toBe(false);
		expect(engineOn(live(1200))).toBe(true);
		expect(engineOn(missing)).toBeUndefined();
	});
});

describe('driving or parked', () => {
	const fast = (value: number | string): Signal => ({
		ts: now,
		tier: 'fast',
		...(typeof value === 'number' ? { num: value } : { text: value })
	});
	const driving = (ago: number) => ({ driving: true, at: now - ago });
	it('drives when it moves or is in gear, and parks in P', () => {
		expect(nextMode(parked, state({ speed_kmh: fast(3) }), now).driving).toBe(true);
		expect(nextMode(parked, state({ speed_kmh: fast(0), gear: fast('D') }), now).driving).toBe(
			true
		);
		expect(nextMode(driving(0), state({ speed_kmh: fast(0), gear: fast('P') }), now).driving).toBe(
			false
		);
	});
	it('waits out a red light when the gear is unknown', () => {
		const still = state({ speed_kmh: fast(0) });
		expect(nextMode(driving(stillFor - 1), still, now).driving).toBe(true);
		expect(nextMode(driving(stillFor), still, now).driving).toBe(false);
	});
	it('stays on the driving screen when the link drops, for a while', () => {
		expect(nextMode(driving(lostFor - 1), state({}, 'connecting'), now).driving).toBe(true);
		expect(nextMode(driving(lostFor), state({}, 'connecting'), now).driving).toBe(false);
		expect(nextMode(driving(0), state({}, 'adapter-only'), now).driving).toBe(false);
	});
});

describe('phase to screen', () => {
	const phases: Phase[] = [
		'no-permission',
		'bluetooth-off',
		'not-paired',
		'connecting',
		'adapter-only',
		'stopped'
	];
	it('explains every phase but the live one', () => {
		for (const phase of phases) expect(screenFor(phase, false).message?.title).toBeTruthy();
		expect(screenFor('live', false).message).toBeUndefined();
		expect(screenFor(undefined, false)).toEqual({ status: 'Starting' });
	});
	it('never asks for a tap on the road', () => {
		for (const phase of phases) expect(screenFor(phase, true).message).toBeUndefined();
		expect(screenFor('connecting', true).status).toBe('Reconnecting');
	});
	it('sends each button to the right place', () => {
		const call = (phase: Phase) => screenFor(phase, false).message?.action?.call;
		expect(call('no-permission')).toBe('connect');
		expect(call('bluetooth-off')).toBe('openBluetoothSettings');
		expect(call('not-paired')).toBe('openBluetoothSettings');
		expect(call('stopped')).toBe('connect');
		expect(call('connecting')).toBeUndefined();
	});
});

describe('doors', () => {
	const doors = (text: string, age = 0, only?: string[]) =>
		openness(
			state(
				Object.fromEntries(
					(only ?? ['door_fl', 'door_fr', 'door_rl', 'door_rr', 'tailgate', 'hood']).map((key) => [
						key,
						{ text, ts: now - age, tier: 'fast' as const }
					])
				)
			),
			now
		);
	it('says closed only when every one is known to be', () => {
		expect(doorsLine(doors('closed')).text).toBe('All doors closed');
		expect(doorsLine(doors('closed', 60_000)).text).toBe('Doors unknown');
		expect(doorsLine(doors('closed', 0, ['door_fl'])).text).toBe('5 doors unknown');
		expect(doorsLine(doors('ajar')).text).toBe('Doors unknown');
	});
	it('names the open one', () => {
		expect(doorsLine(doors('open', 0, ['tailgate']))).toEqual({
			text: 'Tailgate open',
			open: true
		});
		expect(doorsLine(doors('open', 0, ['door_fl', 'hood'])).text).toBe(
			'Front left door and hood open'
		);
	});
});

describe('starting by itself', () => {
	it('offers a fix only when something is wrong, and never guesses', () => {
		expect(autoStartLine('on').fix).toBeUndefined();
		expect(autoStartLine('off').fix).toBe('Try again');
		expect(autoStartLine('no-permission').fix).toBe('Allow it');
		expect(autoStartLine(undefined)).toEqual({ text: 'Checking with Android' });
	});
});
