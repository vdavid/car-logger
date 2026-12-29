import type { Guide } from './types';

export default {
	id: 'inspection',
	title: 'Get ready for the inspection',
	items: ['inspection'],
	kind: 'shop',
	what: 'A quarter of an hour before it can save a second visit.',
	warnings: [],
	parts: [],
	tools: [],
	sections: [],
	lists: {
		check: [
			{ name: 'All lights, also over the license plate' },
			{
				name: 'The tires’ tread',
				spec: 'at least 1.6 mm, and 3 mm on winter roads from December to March',
				source: ['se-tires', 'se-winter-tires']
			},
			{ name: 'Wipers that wipe clean, and washer fluid in the tank' },
			{ name: 'No warning light on the dashboard' },
			{ name: 'No cracks in the windshield in front of the driver' },
			{ name: 'All seat belts, and the horn' },
			{ name: 'Rear discs with a shiny band, not a rusty one' }
		],
		bring: [
			{ name: 'A warm engine: drive for a while first, so that the exhaust test is fair' },
			{ name: 'Last time’s protocol, if there was a remark' }
		]
	}
} satisfies Guide;
