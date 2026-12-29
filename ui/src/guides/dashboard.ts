import type { Guide } from './types';

export default {
	id: 'dashboard',
	title: 'Clean the dashboard',
	items: ['dashboard cleaning'],
	kind: 'job',
	what: 'Dust off the plastic and the screens.',
	minutes: [10, 20],
	level: 'light',
	every: {
		text: 'Toyota recommends cleaning the inside at least twice a year.',
		source: ['om-eu#368']
	},
	warnings: [
		{
			level: 'danger',
			text: 'No polish, wax, or shine spray. A shiny dashboard mirrors in the windshield and blinds you.',
			source: ['om-eu#368']
		},
		{
			level: 'danger',
			text: 'Nothing wet near the vent under the right front seat. It leads to the hybrid battery.',
			source: ['om-eu#368', 'om-eu#86']
		}
	],
	parts: [],
	tools: [
		{ name: 'Two microfiber cloths' },
		{ name: 'Soft brush' },
		{ name: 'Vacuum cleaner', optional: true }
	],
	sections: [
		{
			title: 'Clean',
			steps: [
				{ id: 'off', do: 'Turn the car off.' },
				{
					id: 'dust',
					do: 'Brush the dust out of the vents and gaps, with the vacuum cleaner’s nozzle next to the brush.',
					view: { camera: 'cabin', highlight: ['air-vents', 'dashboard'] }
				},
				{
					id: 'wipe',
					do: 'Wipe the plastic with a cloth that’s damp with lukewarm water, and wrung out well.',
					detail: 'For stains, a mild soap, well diluted. No alcohol, bleach, or solvents.',
					view: { camera: 'cabin', highlight: ['dashboard'] },
					source: ['om-eu#367', 'om-eu#369']
				},
				{
					id: 'screens',
					do: 'Wipe the screens with a dry microfiber cloth, without pressing.'
				},
				{ id: 'dry', do: 'Wipe everything dry.' }
			]
		}
	]
} satisfies Guide;
