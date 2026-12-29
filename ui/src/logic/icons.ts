/** Which icon goes with what. The icons themselves are in `icons.json`, made by `scripts/icons.mjs`. */

import type icons from '../icons.json';
import type { Lamp } from './telltales';

export type IconName = keyof typeof icons.line | keyof typeof icons.solid;

/** For whatever nobody thought of. */
export const otherIcon: IconName = 'dots-circle-horizontal';

/** By the CRM's words, and the first match wins. So the order matters: an oil filter is about oil, and a battery's fan filter is a filter. */
const kinds: [RegExp, IconName][] = [
	[/\boil\b/, 'oil'],
	[/\bfilters?\b/, 'air-filter'],
	[/\bbrake fluid\b/, 'car-brake-fluid-level'],
	[/\bbrakes?\b/, 'car-brake-worn-linings'],
	[/\b(washer fluid|screenwash)\b/, 'wiper-wash'],
	[/\bwipers?\b/, 'wiper'],
	[/\b(tires?|tyres?|wheels?|rims?)\b/, 'wheel'],
	[/\bcoolant\b/, 'car-coolant-level'],
	[/\b(spark plugs?|engine|exhaust)\b/, 'engine'],
	[/\bhybrid battery\b/, 'battery-3'],
	[/\bbattery\b/, 'battery-automotive'],
	[/\b(ac|a\/c|air conditioning|climate)\b/, 'snowflake'],
	[/\b(gearbox|transmission)\b/, 'automatic-gearbox'],
	[/\b(suspension|shock absorbers?|springs?)\b/, 'car-suspension'],
	[/\b(windshield|windscreen)\b/, 'car-windshield-outline'],
	[/\b(bulbs?|lights?|lamps?|headlights?)\b/, 'bulb'],
	[/\bkeys?\b/, 'key'],
	[/\binspection\b/, 'clipboard-check'],
	[/\binsurance\b/, 'shield-check'],
	[/\btax\b/, 'receipt-tax'],
	[/\bparking\b/, 'parking'],
	[/\btolls?\b/, 'road'],
	[/\b(cleaning|wash|car wash)\b/, 'bucket-droplet'],
	[/\b(fuel|fueling)\b/, 'gas-station'],
	[/^service\b/, 'tool']
];
/** For a CRM category like `service/oil change`, or a cost's part like “Tolls”. */
export const kindIcon = (words: string): IconName =>
	kinds.find(([pattern]) => pattern.test(words.toLowerCase()))?.[1] ?? otherIcon;
/** A maintenance item has only a name, but it's always work on the car. */
export const maintenanceIcon = (name: string) => kindIcon(`service/${name}`);

const groups: Record<string, IconName> = {
	Engine: 'engine',
	'Hybrid system': 'bolt',
	Battery: 'battery-3',
	'Brakes and steering': 'steering-wheel',
	Climate: 'car-fan',
	'Camera and radar': 'camera',
	'Body and lights': 'car',
	Dashboard: 'dashboard',
	Tires: 'wheel'
};
/** For a group in All readings. */
export const groupIcon = (group: string): IconName =>
	Object.hasOwn(groups, group) ? groups[group] : otherIcon;

/** The rear fog light's symbol is the front one's mirror image, on real dashboards too. */
export const lampIcons: Record<Lamp, { name: IconName; flip?: boolean }> = {
	position: { name: 'car-parking-lights' },
	low: { name: 'car-light-dimmed' },
	high: { name: 'car-light-high' },
	'fog-front': { name: 'car-light-fog' },
	'fog-rear': { name: 'car-light-fog', flip: true },
	brake: { name: 'car-brake-parking' }
};
