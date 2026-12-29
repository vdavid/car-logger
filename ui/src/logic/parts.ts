/** Temperatures of the parts in Energy's glass car, for the names there. */

import type { IconName } from './icons';
import type { Reading } from './reading';
import { number } from './format';

/** `part` is the part's name in the picture (`anchors` in `car/hybrid.ts`). */
export const partTemperatures: { key: string; part: string; icon: IconName }[] = [
	{ key: 'hv_battery_c', part: 'Battery', icon: 'battery-3' },
	{ key: 'inverter_c', part: 'Inverter', icon: 'cpu' },
	{ key: 'mg2_c', part: 'Motor', icon: 'circuit-motor' },
	{ key: 'mg1_c', part: 'Generator', icon: 'circuit-generator' }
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
