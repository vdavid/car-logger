import { resetTireWarning } from './shared';
import type { Guide } from './types';

export default {
	id: 'tire-pressure',
	title: 'Check the tire pressure',
	items: ['tire pressure check'],
	kind: 'check',
	what: 'Too little air costs fuel, wears the tires, and makes the car harder to steer. A tire can look fine and still be far too soft.',
	minutes: [10, 15],
	level: 'light',
	every: { text: 'Toyota says every two weeks, or at least once a month.', source: ['om-eu#409'] },
	warnings: [],
	parts: [],
	tools: [{ name: 'Pressure gauge and pump' }],
	sections: [
		{
			title: 'Check',
			steps: [
				{
					id: 'cold',
					do: 'Do it with cold tires: parked for 3 hours or more, or driven less than 1.5 km.',
					source: ['om-eu#409']
				},
				{
					id: 'label',
					do: 'Set the pump to 2.5 bar, for the front and the rear.',
					detail:
						'That’s what the label in the driver’s door frame says for cold tires, also with seven people in the car. It’s for tires of the size 205/60R16 92V. For another size, ask the tire shop.',
					view: { camera: 'left', open: ['door-fl'] },
					source: ['label-tires', 'om-eu#533']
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
							id: 'measure',
							do: 'Take the valve’s cap off, press the gauge on, and read it.',
							expect: {
								good: '2.5 bar, as on the label.',
								otherwise:
									'Add air, or let some out. One that’s always lower than the rest has a leak.'
							},
							view: { camera: 'left', near: 'tire-valve', highlight: ['tire-valve'] },
							source: ['label-tires', 'om-eu#409']
						},
						{
							id: 'cap',
							do: 'Put the cap back on.',
							detail: 'Without it, dirt gets into the valve, and air gets out.',
							source: ['om-eu#410']
						}
					]
				},
				{
					id: 'not-warm',
					do: 'Don’t let air out of warm tires: it’s normal that they show more after a drive.',
					source: ['om-eu#409']
				},
				{
					...resetTireWarning,
					do: 'Only if you chose another pressure than before: press POWER twice without the brake, and hold the tire button until the tire light has blinked slowly 3 times.'
				}
			]
		}
	]
} satisfies Guide;
