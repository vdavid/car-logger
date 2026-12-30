import { expect, test } from 'vitest';
import { finds, tidyName } from './adapter';

test('a name without a letter or digit is the usual one', () => {
	for (const odd of ['', '  ', '-- !', '\n']) expect(tidyName(odd)).toBe('VLINK');
	expect(tidyName('  OBD II\n')).toBe('OBD II');
	expect(tidyName('x'.repeat(500))).toHaveLength(60);
});

test('it finds the same devices as the phone', () => {
	expect(finds('VLINK', 'V-LINK')).toBe(true);
	expect(finds('v-link', 'Android-Vlink')).toBe(true);
	expect(finds('KÉK', 'Kék adapter')).toBe(true);
	expect(finds('V', 'Volvo')).toBe(false);
	expect(finds('Vlinker', 'V-LINK')).toBe(false);
	expect(finds('VLINK', '')).toBe(false);
});
