import type { Guide } from './types';

export default {
	id: 'brake-fluid-change',
	title: 'Get the brake fluid changed',
	items: ['brake fluid replacement'],
	kind: 'shop',
	what: 'Brake fluid takes up water over the years, and then brakes worse when it’s hot. This car’s brakes are run by a computer, so this is a job for a shop with Toyota’s tester.',
	warnings: [
		{
			level: 'danger',
			text: 'Not a home job. Toyota says that bleeding these brakes without its tester stays incomplete and can lead to an accident.',
			source: ['rm-brake-bleeding']
		}
	],
	parts: [],
	tools: [],
	sections: [],
	lists: {
		ask: [
			{
				name: 'Fresh brake fluid',
				spec: 'DOT 3 or DOT 4, as in the manual',
				source: ['om-eu#532', 'rm-brake-bleeding']
			},
			{
				name: 'Bleeding with Techstream, Toyota’s tester, at all four wheels',
				source: ['rm-brake-bleeding']
			},
			{ name: 'Fault codes read and cleared afterward', source: ['rm-brake-bleeding'] }
		],
		check: [
			{ name: 'The brake pedal is firm, and as high as before' },
			{ name: 'The fluid is between MIN and MAX', source: ['rm-brake-bleeding'] },
			{ name: 'No brake warning on the dashboard' }
		]
	},
	lookUp: [
		'How often: the European schedule wasn’t found, and the American one for this model doesn’t list it. Ask the shop to measure the water in it.'
	]
} satisfies Guide;
