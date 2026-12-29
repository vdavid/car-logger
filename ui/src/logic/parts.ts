/** Temperatures of the parts in Energy's glass car, for the names there. */

import type { Reading } from './reading';
import { number } from './format';

/** `part` is the part's name in the picture (`anchors` in `car/hybrid.ts`). */
export const partTemperatures = [
	{ key: 'hv_battery_c', part: 'Battery' },
	{ key: 'inverter_c', part: 'Inverter' },
	{ key: 'mg2_c', part: 'Motor' },
	{ key: 'mg1_c', part: 'Generator' }
];

/** Live ones only. The picture has no room for an age, so an old one keeps its tile. */
export function partNotes(get: (key: string) => Reading): Record<string, string> {
	return Object.fromEntries(
		partTemperatures.flatMap(({ key, part }) => {
			const reading = get(key);
			return reading.kind === 'live' && reading.num !== undefined
				? [[part, `${number(reading.num)}\u00a0°C`]]
				: [];
		})
	);
}
