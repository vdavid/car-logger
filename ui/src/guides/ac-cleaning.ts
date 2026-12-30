import { outdoors } from './shared';
import type { Guide } from './types';

export default {
	id: 'ac-cleaning',
	title: 'Clean the A/C',
	items: ['A/C cleaning'],
	kind: 'job',
	what: 'Mold grows on the A/C’s cold, wet part and smells. A cleaning foam for car A/Cs washes it off.',
	minutes: [40, 60],
	level: 'medium',
	warnings: [
		outdoors,
		{
			level: 'danger',
			text: 'The vent under the right front seat leads to the hybrid battery. Cover it while you spray, and uncover it before you switch the car on: without air, the battery overheats.',
			source: ['om-eu#86', 'om-eu#368']
		},
		{
			level: 'danger',
			text: 'The can may be flammable. Do it outdoors, don’t smoke, and air the car out before anything electric runs.'
		},
		{
			level: 'care',
			text: 'Don’t spray into the fan or on plugs behind the lower glove box. Water there can also upset the airbags.',
			source: ['om-eu#368']
		}
	],
	parts: [{ name: 'A/C cleaning foam with a long hose' }, { name: 'New cabin air filter' }],
	tools: [{ name: 'Plastic sheet and towels' }, { name: 'Tray for under the car' }],
	sections: [
		{
			title: 'Clean',
			steps: [
				{
					id: 'leaflet',
					do: 'Read the can’s leaflet first. Where it differs from these steps, follow the leaflet.'
				},
				{
					id: 'cover',
					do: 'Outdoors, turn the car off, take the key away, and cover the floor and the vent under the right front seat.',
					view: {
						camera: 'cabin',
						near: 'battery-vent',
						open: ['door-fr'],
						highlight: ['battery-vent']
					},
					source: ['om-eu#86', 'om-eu#368']
				},
				{
					id: 'filter-out',
					do: 'Take the old cabin air filter out, and keep it. You’ll need it once more.',
					guide: 'cabin-filter',
					view: {
						camera: 'cabin',
						near: 'cabin-air-filter',
						open: ['door-fr', 'glove-box'],
						off: ['cabin-filter-cover'],
						highlight: ['cabin-air-filter'],
						move: { part: 'cabin-air-filter', way: 'out' }
					},
					source: ['om-eu#413']
				},
				{
					id: 'foam',
					do: 'Lead the hose to the A/C’s cold part as the leaflet says, and spray the foam in.',
					detail: 'Pull the hose back slowly while you spray. The car stays off the whole time.'
				},
				{
					id: 'wait',
					do: 'Let it work for as long as the leaflet says.',
					expect: {
						good: 'Dirty water drips out under the car, and nothing inside.',
						otherwise: 'Water in the cabin: stop, and dry it up.'
					}
				},
				{
					id: 'uncover',
					do: 'Take the covers off the vent and the floor, and wipe up what’s wet around them.',
					expect: {
						good: 'The vent is open and dry.',
						otherwise: 'Foam or water got into it: don’t switch the car on, and call a shop.'
					},
					view: {
						camera: 'cabin',
						near: 'battery-vent',
						open: ['door-fr'],
						highlight: ['battery-vent']
					},
					source: ['om-eu#86', 'om-eu#368']
				},
				{
					id: 'air-out',
					do: 'Open all doors, and let the foam’s gas blow out for as long as the leaflet says, until nothing smells of it.',
					warn: {
						level: 'danger',
						text: 'The car stays off until then. A spark from the fan or a switch could light the gas.'
					},
					view: {
						camera: 'cabin',
						open: ['door-fl', 'door-fr', 'door-rl', 'door-rr'],
						highlight: ['air-vents']
					}
				},
				{
					id: 'old-filter-in',
					do: 'Put the old cabin air filter and its cover back in, only for the drying.',
					detail: 'The fan must never run without a filter.',
					view: {
						camera: 'cabin',
						near: 'cabin-air-filter',
						open: ['door-fr', 'glove-box'],
						off: ['cabin-filter-cover'],
						highlight: ['cabin-air-filter'],
						move: { part: 'cabin-air-filter', way: 'in' }
					},
					source: ['om-eu#414']
				},
				{
					id: 'dry',
					do: 'With the doors still open, switch the car on, and run the fan on high without the A/C until the air is dry.',
					warn: outdoors,
					view: {
						camera: 'cabin',
						open: ['door-fl', 'door-fr', 'door-rl', 'door-rr'],
						highlight: ['air-vents']
					}
				},
				{
					id: 'filter-in',
					do: 'Turn the car off, take the old cabin air filter out, and put the new one in.',
					guide: 'cabin-filter',
					view: {
						camera: 'cabin',
						near: 'cabin-air-filter',
						open: ['door-fr', 'glove-box'],
						off: ['cabin-filter-cover'],
						highlight: ['cabin-air-filter'],
						move: { part: 'cabin-air-filter', way: 'in' }
					},
					source: ['om-eu#413', 'om-eu#414']
				}
			]
		}
	],
	lookUp: [
		'Air that isn’t cold enough: foam doesn’t help with that, and a shop has to check the refrigerant. This car has R-1234yf. Older ones have R-134a, and the two must not mix, so ask the shop whether it does this one.',
		'The best way in for the hose on this car. Toyota’s manuals don’t describe a foam cleaning, so ask the maker of the foam, or let a shop do it.'
	]
} satisfies Guide;
