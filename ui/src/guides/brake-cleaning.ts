import type { Guide } from './types';

export default {
	id: 'brake-cleaning',
	title: 'Rinse the brakes',
	items: ['brake cleaning'],
	kind: 'job',
	what: 'Washes off dust and road salt, which make the brakes rust. It doesn’t free stuck pins: that takes the wheels off.',
	minutes: [10, 15],
	level: 'light',
	warnings: [
		{
			level: 'care',
			text: 'No strong jet close to the brakes, rubber boots, cables, or the suspension: it breaks them.',
			source: ['om-eu#365']
		},
		{
			level: 'care',
			text: 'Let the brakes cool first. Cold water on hot discs can warp them.'
		}
	],
	parts: [],
	tools: [{ name: 'Water from a hose, or the lance at a car wash from well away' }],
	sections: [
		{
			title: 'Rinse',
			steps: [
				{
					id: 'wheels',
					each: [
						{ id: 'fl', name: 'Front left' },
						{ id: 'fr', name: 'Front right' },
						{ id: 'rr', name: 'Rear right' },
						{ id: 'rl', name: 'Rear left' }
					],
					steps: [
						{
							id: 'rinse',
							do: 'Rinse the disc, the caliper, and the inside of the rim through the spokes.',
							detail: 'Water is enough. Stay well away with a strong jet.',
							source: ['om-eu#365'],
							view: {
								camera: 'left',
								near: 'wheel-fl',
								highlight: ['brake-disc-front', 'brake-caliper-front'],
								ghost: ['wheel-fl']
							}
						}
					]
				},
				{
					id: 'dry',
					do: 'Drive off, and brake gently a few times until the brakes grip as usual.',
					detail: 'Wet brakes grip later. Braking also dries them, so they don’t rust overnight.',
					warn: { level: 'danger', text: 'Check that nobody is close behind you.' }
				},
				{
					id: 'more',
					do: 'If a wheel squeals or gets hotter than the others, look at its brake.',
					guide: 'rear-brakes'
				}
			]
		}
	]
} satisfies Guide;
