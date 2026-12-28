import { describe, expect, it } from 'vitest';
import type { CarState } from '../bridge';
import { parseFaults } from './faultNames';
import { spreadOf, trimText, troublesOf } from './troubles';

const now = 1_000_000_000;
const car = (values: Record<string, number | string>, age = 0) =>
	({
		now,
		link: { phase: 'live', since: 0 },
		signals: Object.fromEntries(
			Object.entries(values).map(([key, value]) => [
				key,
				{
					...(typeof value === 'number' ? { num: value } : { text: value }),
					ts: now - age,
					tier: 'slow'
				}
			])
		)
	}) as unknown as CarState;

describe('troubles', () => {
	it('has none for a healthy or a silent car', () => {
		expect(troublesOf(null, now)).toEqual([]);
		expect(
			troublesOf(car({ mil: 'off', fault_count: 0, fault_codes: '', battery_12v: 14.6 }), now)
		).toEqual([]);
	});
	it('minds doors, belts, and the parking brake only on the move', () => {
		const open = { tailgate: 'open', parking_brake: 'on', belt_driver: 'off' };
		expect(troublesOf(car({ ...open, speed_kmh: 0 }), now)).toEqual([]);
		expect(troublesOf(car({ ...open, speed_kmh: 20 }), now)).toEqual([
			'Tailgate open',
			'Parking brake is on',
			'Your belt is off'
		]);
	});
	it('warns from live values, and keeps stored codes', () => {
		const values = { coolant_c: 115, battery_12v: 11.2, mil: 'on', fault_count: 2 };
		expect(troublesOf(car(values), now)).toEqual([
			'Engine is too hot',
			'Engine light on, 2 fault codes',
			'12 V battery is low'
		]);
		expect(troublesOf(car(values, 600_000), now)).toEqual(['Engine light on, 2 fault codes']);
	});
	it('counts the codes when that is all there is', () => {
		expect(troublesOf(car({ fault_codes: 'P0A80' }), now)).toEqual(['1 fault code']);
	});
});

it('names codes, and says at least where an unknown one is from', () => {
	expect(parseFaults('')).toEqual([]);
	expect(parseFaults('p0a80, P0A80,C1234,')).toEqual([
		{ code: 'P0A80', name: 'Hybrid battery needs replacing' },
		{ code: 'C1234', name: 'Brakes and steering' }
	]);
});
it('judges the spread as it is shown', () => {
	expect(spreadOf(25.6, 25.9)).toEqual({ volts: 0.3, wide: false });
	expect(spreadOf(25.6, 25.91).wide).toBe(true);
	expect(spreadOf(25.9, 25.6).volts).toBe(0);
});
it('says which way the engine corrects its fuel', () => {
	expect(trimText(0.4)).toBe('Spot on');
	expect(trimText(9.375)).toBe('9% extra fuel');
	expect(trimText(-4.69)).toBe('5% less fuel');
});
