import { closeHood, openHood, orangeCables, rags, startsByItself } from './shared';
import type { Guide, View } from './types';

const tank: View = {
	camera: 'bay',
	near: 'brake-fluid-tank',
	open: ['hood'],
	ghost: ['cowl-cover'],
	highlight: ['brake-fluid-tank']
};

export default {
	id: 'brake-fluid-level',
	title: 'Check the brake fluid',
	items: ['brake fluid check'],
	kind: 'check',
	what: 'The level tells about leaks and worn pads. The color gives a hint of the fluid’s age.',
	minutes: [5, 10],
	level: 'light',
	warnings: [
		startsByItself,
		orangeCables,
		{
			level: 'care',
			text: 'Brake fluid eats paint and hurts eyes. Rinse spills with water at once.',
			source: ['om-eu#374', 'rm-brake-bleeding']
		}
	],
	parts: [
		{
			name: 'Brake fluid, in case it’s low',
			spec: 'DOT 3 or DOT 4, from a bottle that was never opened',
			source: ['om-eu#532'],
			optional: true
		}
	],
	tools: [rags, { name: 'Lamp' }],
	sections: [
		{
			title: 'Check',
			steps: [
				{
					id: 'level-ground',
					do: 'Park on level ground, turn the car off, and take the key away.'
				},
				openHood,
				{
					id: 'level',
					do: 'Find the tank in front of the driver, right below the windshield. Read the level on its side.',
					detail: 'A lamp from behind helps. The cap can stay on.',
					expect: {
						good: 'Between MIN and MAX.',
						otherwise:
							'It sinks a little as the pads wear, so check those. Near or below MIN, or sinking again soon: there may be a leak. Have it looked at before you drive far.'
					},
					guide: 'brake-check',
					view: tank,
					source: ['rm-brake-bleeding', 'om-eu#374']
				},
				{
					id: 'color',
					do: 'Look at the color.',
					expect: {
						good: 'Clear, and yellowish.',
						otherwise: 'Brown or cloudy fluid is old. Have it changed.'
					},
					guide: 'brake-fluid-change',
					view: tank
				},
				closeHood
			]
		}
	],
	lookUp: [
		'How much water in the fluid is too much: Toyota’s manuals for this car don’t say. If you use a tester, go by its own leaflet.'
	]
} satisfies Guide;
