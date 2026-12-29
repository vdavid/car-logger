import type { Guide } from './types';

export default {
	id: 'tire-wear',
	title: 'Check the tires for wear',
	items: ['tire wear check'],
	kind: 'check',
	what: 'The tread moves water and slush out of the way. Uneven wear also tells about pressure and alignment.',
	minutes: [10, 15],
	level: 'light',
	warnings: [],
	parts: [],
	tools: [{ name: 'Tread depth gauge' }, { name: 'Lamp' }],
	sections: [
		{
			title: 'Check',
			steps: [
				{
					id: 'steer',
					do: 'Park with the front wheels turned to one side, so that you see their whole tread. Turn the car off.'
				},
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
							id: 'depth',
							do: 'Measure the main grooves on the inside, in the middle, and on the outside.',
							expect: {
								good: 'Summer tires: well over 1.6 mm. Winter tires: over 4 mm.',
								otherwise:
									'Less than 1.6 mm is illegal in Sweden, and so is less than 3 mm on winter roads from December to March. Winter tires lose their grip in snow below 4 mm.'
							},
							view: { camera: 'front-left', near: 'wheel-fl', highlight: ['wheel-fl'] },
							source: ['se-tires', 'se-winter-tires', 'om-eu#396']
						},
						{
							id: 'even',
							do: 'Compare the three depths.',
							expect: {
								good: 'About the same all across.',
								otherwise:
									'Both edges worn: too little air. The middle worn: too much. One edge worn: have the wheels aligned.'
							},
							guide: 'wheel-alignment'
						},
						{
							id: 'damage',
							do: 'Look at the tread and both sides of the tire.',
							expect: {
								good: 'No cuts, cracks, bulges, or nails.',
								otherwise: 'A bulge, or a cut down to the threads: don’t drive on it.'
							},
							source: ['om-eu#396']
						}
					]
				},
				{
					id: 'age',
					do: 'Read the four digits at the end of the DOT code: the week and the year that the tire was made.',
					expect: {
						good: 'Under 6 years old.',
						otherwise: 'Have an expert look at it, also when it seems fine.'
					},
					source: ['om-eu#396']
				}
			]
		}
	]
} satisfies Guide;
