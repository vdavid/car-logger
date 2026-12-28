import { expect, it } from 'vitest';
import { formatPlate } from './plateText';

it('writes a plate the way it stands on the car', () => {
	expect(formatPlate('abc123')).toBe('ABC 123');
	expect(formatPlate('XYZ 98K')).toBe('XYZ 98K');
	expect(formatPlate(' my car ')).toBe('MY CAR');
	expect(formatPlate('')).toBe('');
});
