import { describe, expect, it } from 'vitest';
import icons from '../icons.json';
import { groupIcon, kindIcon, lampIcons, maintenanceIcon, otherIcon } from './icons';
import { groups } from './readings';

describe('icons', () => {
	it.each([
		// The cost per km's parts, by the names `costs.ts` gives them
		['Fuel', 'gas-station'],
		['Insurance', 'shield-check'],
		['Vehicle tax', 'receipt-tax'],
		['Inspection', 'clipboard-check'],
		['Parking', 'parking'],
		['Tolls', 'road'],
		['Tires', 'wheel'],
		['Service and repairs', 'tool'],
		['Cleaning', 'bucket-droplet'],
		['Other', otherIcon],
		// The CRM's own categories
		['service/oil change', 'oil'],
		['service/oil filter', 'oil'],
		['service/cabin filter', 'air-filter'],
		['service/switch to winter tires', 'wheel'],
		['service/wheel alignment', 'wheel'],
		['service/brakes', 'car-brake-worn-linings'],
		['service/something new', 'tool'],
		['legal/failed inspection', 'clipboard-check'],
		['usage/parking penalty', 'parking'],
		['usage/toll', 'road'],
		['cleaning/car wash', 'bucket-droplet'],
		['usage/something new', otherIcon],
		['', otherIcon]
	])('knows %s', (words, icon) => expect(kindIcon(words)).toBe(icon));

	it.each([
		['hybrid battery fan filter', 'air-filter'],
		['hybrid battery check', 'battery-3'],
		['12 V battery', 'battery-automotive'],
		['brake fluid', 'car-brake-fluid-level'],
		['spark plugs', 'engine'],
		['Inspection', 'clipboard-check'],
		['foil and tinting', 'tool']
	])('knows the maintenance of %s', (name, icon) => expect(maintenanceIcon(name)).toBe(icon));

	it('has one for each group of readings, and a neutral one for the rest', () => {
		for (const group of groups)
			expect(groupIcon(group) === otherIcon, group).toBe(group === 'Other');
		expect(groupIcon('constructor')).toBe(otherIcon);
	});

	it('tells the lamps apart', () => {
		const all = Object.values(lampIcons).map(({ name, flip }) => `${name} ${flip ?? false}`);
		expect(new Set(all).size).toBe(all.length);
	});

	it('bundles only paths', () => {
		for (const [name, d] of [...Object.entries(icons.line), ...Object.entries(icons.solid)])
			expect(d, name).toMatch(/^M[\d\sMLHVCSQTAZ.,-]+$/i);
	});
});
