import type { Guide } from './types';

export default {
	id: 'engine-coolant',
	title: 'Get the engine’s coolant changed',
	items: ['engine coolant replacement'],
	kind: 'shop',
	what: 'Coolant loses its protection against rust with the years. Changing it means lifting the car, and then letting the hot engine run with the hood open until all the air is out. Leave that to a shop. The level you can check at home.',
	every: {
		text: 'Only the American schedule was found: first at 161,000 km (100,000 miles) or 10 years, then every 80,000 km (50,000 miles) or 5 years.',
		source: ['schedule-us']
	},
	warnings: [
		{
			level: 'care',
			text: 'Air left in the system can overheat the engine. Keep an eye on the temperature on the first drives.'
		}
	],
	parts: [],
	tools: [],
	sections: [],
	lists: {
		ask: [
			{
				name: 'Toyota Super Long Life Coolant, or one of the same kind',
				spec: '6.9 l. This car has exhaust heat recovery, and one without it takes 6.5',
				source: ['om-eu#385', 'om-eu#530', 'parts-catalog']
			},
			{
				name: 'All the air let out, with the engine warm and in maintenance mode',
				source: ['rm-engine-coolant', 'rm-maintenance-mode']
			},
			{ name: 'A look for leaks afterward', source: ['rm-engine-coolant'] },
			{
				name: 'A check of the thermostat, if the engine takes long to get warm. The coolant is out then anyway'
			},
			{ name: 'A price for the hybrid system’s coolant too. It’s a separate one' }
		],
		check: [
			{
				name: 'The next morning, with the engine cold: the level is between LOW and FULL',
				source: ['om-eu#385']
			},
			{ name: 'The same again after the first week' },
			{ name: 'Dry ground where the car stood' },
			{ name: 'Warm air from the heating, and no temperature warning' }
		]
	}
} satisfies Guide;
