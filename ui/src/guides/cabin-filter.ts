import type { Guide } from './types';

export default {
	id: 'cabin-filter',
	title: 'Change the cabin air filter',
	items: ['cabin air filter change', 'cabin air filter', 'cabin filter'],
	kind: 'job',
	what: 'It cleans the air that comes out of the vents. A clogged one makes the fan loud and the windows foggy.',
	minutes: [5, 15],
	level: 'light',
	warnings: [],
	parts: [
		{
			name: 'Cabin air filter',
			spec: 'about 211 × 193 × 30 mm',
			source: ['this-car']
		}
	],
	tools: [{ name: 'Vacuum cleaner', optional: true }],
	sections: [
		{
			title: 'Change it',
			steps: [
				{ id: 'car-off', do: 'Turn the car off.', source: ['om-eu#413'] },
				{
					id: 'glove-box',
					do: 'Open the lower glove box and take out the cover in it.',
					detail: 'There are two, one above the other. The filter is behind the lower one.',
					view: {
						camera: 'cabin',
						near: 'glove-box',
						open: ['door-fr', 'glove-box'],
						highlight: ['glove-box'],
						move: { part: 'glove-box', way: 'down' }
					},
					source: ['om-eu#413']
				},
				{
					id: 'cover-off',
					do: 'Press the clip on the filter’s own cover, and pull the cover off.',
					view: {
						camera: 'cabin',
						near: 'cabin-filter-cover',
						open: ['door-fr', 'glove-box'],
						highlight: ['cabin-filter-cover'],
						move: { part: 'cabin-filter-cover', way: 'out' }
					},
					source: ['om-eu#413']
				},
				{
					id: 'filter-out',
					do: 'Slide the old filter straight out.',
					detail: 'Keep it level, or the leaves on it fall into the fan.',
					view: {
						camera: 'cabin',
						near: 'cabin-air-filter',
						open: ['door-fr', 'glove-box'],
						off: ['cabin-filter-cover'],
						highlight: ['cabin-air-filter'],
						move: { part: 'cabin-air-filter', way: 'out' }
					},
					source: ['om-eu#414']
				},
				{ id: 'vacuum', do: 'Vacuum the slot if there’s dirt in it.' },
				{
					id: 'filter-in',
					do: 'Slide the new one in, with the UP marks pointing up.',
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
					id: 'close-up',
					do: 'Click both covers back on, and close the lower glove box.',
					view: {
						camera: 'cabin',
						near: 'glove-box',
						open: ['door-fr'],
						highlight: ['glove-box', 'cabin-filter-cover']
					}
				},
				{
					id: 'try',
					do: 'Turn the fan up.',
					expect: {
						good: 'Air flows freely, and nothing rattles.',
						otherwise: 'Open it again, and look for something in the fan.'
					},
					view: { camera: 'cabin', highlight: ['air-vents'] },
					source: ['om-eu#414']
				}
			]
		}
	]
} satisfies Guide;
