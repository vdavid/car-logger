import type { Guide } from './types';

export default {
	id: 'waxing',
	title: 'Wax the paint',
	items: ['body waxing'],
	kind: 'job',
	what: 'Wax keeps water and dirt off the paint. It’s due when water no longer stands in beads on clean paint.',
	minutes: [60, 120],
	level: 'light',
	warnings: [
		{
			level: 'care',
			text: 'No wax on the lamps: it can harm their lenses. A panoramic roof doesn’t like it either.',
			source: ['om-eu#365', 'om-eu#366']
		}
	],
	parts: [{ name: 'Car wax' }, { name: 'Car shampoo' }],
	tools: [{ name: 'Two microfiber cloths' }, { name: 'Sponge and bucket' }],
	sections: [
		{
			title: 'Wax',
			steps: [
				{
					id: 'beads',
					do: 'Pour a little water on clean paint.',
					expect: {
						good: 'It stands in beads: the wax still works.',
						otherwise: 'It spreads out: time to wax.'
					},
					source: ['om-eu#362']
				},
				{
					id: 'wash',
					do: 'Wash the car in the shade, and dry it.',
					detail: 'Switch the wipers off first, so AUTO doesn’t start them.',
					source: ['om-eu#362', 'om-eu#364']
				},
				{
					id: 'cool',
					do: 'Wait until the paint is cool.',
					source: ['om-eu#362']
				},
				{
					id: 'apply',
					do: 'Rub a thin layer on, one panel at a time, and polish it with the second cloth.',
					detail: 'The can says how long it has to dry.',
					view: { camera: 'front-left', highlight: ['body'] }
				},
				{
					id: 'glass',
					do: 'Wipe wax off the windows, the lamps, and the black plastic.',
					view: { camera: 'front-left', highlight: ['windshield', 'lamps-front'] },
					source: ['om-eu#365']
				}
			]
		}
	]
} satisfies Guide;
