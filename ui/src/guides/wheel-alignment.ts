import type { Guide } from './types';

export default {
	id: 'wheel-alignment',
	title: 'Get the wheels aligned',
	items: ['wheel alignment'],
	kind: 'shop',
	what: 'Wheels that don’t point straight wear the tires on one edge and cost fuel. It’s worth it when the car pulls to a side, the steering wheel sits crooked, or a tire wears unevenly.',
	warnings: [],
	parts: [],
	tools: [],
	sections: [],
	lists: {
		check: [
			{ name: 'On a flat, straight road, does the car roll straight by itself?' },
			{ name: 'Is the steering wheel straight then?' },
			{ name: 'Are the tires worn evenly, and at the right pressure?' }
		],
		ask: [
			{ name: 'A printout with the values before and after' },
			{
				name: 'Whether anything in the steering or suspension is loose. Aligning doesn’t help then'
			},
			{
				name: 'A steering wheel that’s straight, and no new warning lights when you get the car back'
			}
		]
	}
} satisfies Guide;
