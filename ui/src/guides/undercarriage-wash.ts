import type { Guide } from './types';

export default {
	id: 'undercarriage-wash',
	title: 'Wash the underside',
	items: ['undercarriage wash'],
	kind: 'job',
	what: 'Gets the winter’s salt off the metal, so it rusts less. Best done in spring, after the last salted roads.',
	minutes: [10, 20],
	level: 'light',
	warnings: [
		{
			level: 'care',
			text: 'The exhaust stays hot for a while after a drive. Don’t touch it.',
			source: ['om-eu#364']
		},
		{
			level: 'danger',
			text: 'Never crawl under the car for this. Use a wash with nozzles in the floor, a lift, or a long lance.'
		}
	],
	parts: [],
	tools: [],
	sections: [
		{
			title: 'Wash',
			steps: [
				{
					id: 'prepare',
					do: 'Close the windows, the hood, and the tailgate, and switch the wipers off.',
					detail: 'In AUTO, they could start in the wash and break.',
					source: ['om-eu#366']
				},
				{
					id: 'wash',
					do: 'Pick a wash that also cleans the underside, or rinse it with the lance from all sides.',
					detail:
						'Wheel arches and sills collect the most. Keep a strong lance well away from brakes, rubber boots, and cables.',
					source: ['om-eu#365'],
					view: { camera: 'under-rear', highlight: ['under-cover', 'exhaust'] }
				},
				{
					id: 'look',
					do: 'Look at the sills and the wheel arches with a lamp.',
					expect: {
						good: 'Clean, with whole paint.',
						otherwise: 'Bare or rusty spots: have them treated before next winter.'
					},
					view: { camera: 'left', highlight: ['body'] },
					source: ['om-eu#365']
				}
			]
		}
	]
} satisfies Guide;
