import { orangeCables, outdoors } from './shared';
import type { Guide, View } from './types';

const vent: View = {
	camera: 'cabin',
	near: 'battery-vent',
	open: ['door-fr'],
	highlight: ['battery-vent'],
	show: ['hybrid-battery']
};

export default {
	id: 'hybrid-battery',
	title: 'Check the hybrid battery from outside',
	items: ['150–300V battery check', 'hybrid battery check', 'hybrid battery fan filter'],
	kind: 'check',
	what: 'The big battery sits between the front seats. Heat ages it, so its air has to flow freely. You only look, clean the vent, and read values. The battery itself stays closed.',
	minutes: [15, 20],
	level: 'light',
	warnings: [
		{
			level: 'danger',
			text: 'Never open the battery or the service plug’s cover under the console box. The voltage inside kills.',
			source: ['om-eu#88']
		},
		orangeCables,
		{
			level: 'danger',
			text: 'No water or spray near the vent. It can cause a short circuit and a fire.',
			source: ['om-eu#368', 'om-eu#90']
		}
	],
	parts: [],
	tools: [{ name: 'Lamp' }, { name: 'Vacuum cleaner with a soft brush' }],
	sections: [
		{
			title: 'The vent',
			steps: [
				{ id: 'car-off', do: 'Turn the car off.' },
				{
					id: 'find',
					do: 'Slide the right front seat back, and find the vent under it, beside the console.',
					view: vent,
					source: ['om-eu#86']
				},
				{
					id: 'look',
					do: 'Look into it with a lamp.',
					expect: {
						good: 'No dust on the grille, and nothing in front of it.',
						otherwise: 'Clear away bags, mats, and toys, and clean it.'
					},
					view: vent,
					source: ['om-eu#86', 'om-eu#90']
				},
				{
					id: 'clean',
					do: 'Vacuum the grille with the soft brush.',
					detail: 'Don’t blow into it: that pushes the dust into the battery.',
					view: vent,
					source: ['om-eu#90']
				}
			]
		},
		{
			title: 'The values',
			steps: [
				{
					id: 'fan',
					do: 'After a warm drive, listen under the seat while the car is on, outdoors.',
					warn: outdoors,
					expect: {
						good: 'Silence, or a soft, even rush of air.',
						otherwise: 'Loud, scraping, or whistling: have the fan checked and cleaned.'
					},
					detail:
						'Cleaning the fan itself is a job for a shop. Dust, lint, and long days, like a taxi’s, clog it sooner.',
					view: vent,
					source: ['om-eu#84']
				},
				{
					id: 'blocks',
					do: 'On Service, open “Battery blocks”, and look at how the blocks differ at rest and over the last months.',
					expect: {
						good: 'The lines stay level: no block moves away from the others.',
						otherwise:
							'A block that moves away from the others over months may be aging. Have the hybrid battery checked.'
					}
				},
				{
					id: 'warnings',
					do: 'Check the dashboard.',
					expect: {
						good: 'No hybrid warning.',
						otherwise: 'Have the fault codes read soon, and don’t open anything.'
					}
				}
			]
		}
	],
	lookUp: [
		'How often the fan needs a cleaning: Toyota’s only number was for other American models, and it has withdrawn it.',
		'How far apart the blocks may be: Toyota’s limit for this lithium battery wasn’t found. The car sets a fault code when it’s too much.',
		'Whether there’s a filter behind the grille: the owner’s manual of this seven-seater shows only a vent.'
	]
} satisfies Guide;
