import { describe, expect, it } from 'vitest';
import type { Drivetrain } from './drivetrain';
import { machineryNote, machineryRows } from './machinery';

const turning = (rpm: number) => ({ rpm, source: 'gears' as const });
const live: Drivetrain = {
	state: 'live',
	engine: turning(1504),
	ring: 1244,
	generator: turning(-2180),
	motor: turning(3280),
	kw: { engine: 12.4, generator: -5.21, motor: 6.5 },
	burns: true,
	missing: []
};
const powers = (more: Partial<Drivetrain>) =>
	machineryRows({ ...live, ...more }).map(({ tone, power }) => [tone, power]);

describe('machineryRows', () => {
	it('say which way each one’s power goes', () => {
		expect(powers({})).toEqual([
			['fuel', '12 kW from petrol'],
			['in', '5.2 kW of electricity'],
			['out', '6.5 kW of drive']
		]);
	});
	it('round the speed, and leave its direction to the picture', () => {
		const digits = machineryRows(live).map(({ speed }) => speed.replace(/\D/g, ''));
		expect(digits).toEqual(['1500', '2180', '3280']);
	});
	it('know an engine that’s off from one that’s dragged along', () => {
		expect(powers({ engine: turning(0), burns: false })[0]).toEqual(['quiet', 'Off']);
		expect(powers({ burns: false })[0]).toEqual(['quiet', 'No petrol']);
	});
	it('claim no power that nobody measured', () => {
		expect(powers({ kw: {}, burns: undefined }).map(([, power]) => power)).toEqual([
			undefined,
			undefined,
			undefined
		]);
	});
	it('are empty when nothing turns', () => {
		expect(machineryRows({ ...live, state: 'doubtful' })).toEqual([]);
		expect(machineryRows({ ...live, state: 'waiting' })).toEqual([]);
	});
});

describe('machineryNote', () => {
	it('says how to read the picture, or why nothing turns', () => {
		expect(machineryNote(live)).toBe('Shown 200 times slower');
		expect(machineryNote({ ...live, state: 'doubtful' })).toContain('contradict');
		expect(machineryNote({ ...live, state: 'waiting', missing: ['engine'] })).toBe(
			'No recent reading of the engine’s speed, so nothing turns.'
		);
	});
});
