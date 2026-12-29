import { carOff, closeHood, openHood, orangeCables, rags, startsByItself } from './shared';
import type { Guide } from './types';

export default {
	id: 'engine-air-filter',
	title: 'Change the engine’s air filter',
	items: ['air filter change', 'engine air filter', 'engine air filter change'],
	kind: 'job',
	what: 'It keeps dust out of the engine. How dirty it is matters more than its age.',
	minutes: [5, 15],
	level: 'light',
	warnings: [startsByItself, orangeCables],
	parts: [
		{
			name: 'Engine air filter',
			spec: 'one for this engine and car. Hold it against the old one before you fit it'
		}
	],
	tools: [rags, { name: 'Vacuum cleaner', optional: true }],
	sections: [
		{
			title: 'Change it',
			steps: [
				carOff,
				openHood,
				{
					id: 'lid-open',
					do: 'Open the two clamps of the filter box, and lift its lid.',
					detail:
						'The lid stays on its hose. If it doesn’t lift far enough, loosen the hose’s band. Mind the sensor’s cable.',
					view: {
						camera: 'bay',
						near: 'air-filter-box',
						open: ['hood'],
						highlight: ['air-filter-box'],
						move: { part: 'air-filter-box', way: 'up' }
					},
					source: ['rm-air-filter']
				},
				{
					id: 'filter-out',
					do: 'Lift the old filter out, and hold it against the light.',
					expect: {
						good: 'Light shines through all over: it could stay for now.',
						otherwise: 'Gray, full of dirt, or oily: put in the new one.'
					},
					view: {
						camera: 'bay',
						near: 'air-filter',
						open: ['hood'],
						ghost: ['air-filter-box'],
						highlight: ['air-filter'],
						move: { part: 'air-filter', way: 'up' }
					}
				},
				{
					id: 'wipe',
					do: 'Wipe or vacuum the box, and check that no leaf or rag stays in it.',
					warn: {
						level: 'care',
						text: 'Don’t run the engine without the filter: dust wears it out.',
						source: ['om-eu#374']
					}
				},
				{
					id: 'filter-in',
					do: 'Lay the new filter in, the same way up as the old one, with its rubber edge flat all around.',
					view: {
						camera: 'bay',
						near: 'air-filter',
						open: ['hood'],
						ghost: ['air-filter-box'],
						highlight: ['air-filter'],
						move: { part: 'air-filter', way: 'down' }
					}
				},
				{
					id: 'lid-close',
					do: 'Close the lid and both clamps.',
					expect: {
						good: 'The lid sits flat, without a gap.',
						otherwise: 'Lay the filter in again.'
					},
					view: {
						camera: 'bay',
						near: 'air-filter-box',
						open: ['hood'],
						highlight: ['air-filter-box'],
						move: { part: 'air-filter-box', way: 'down' }
					}
				},
				closeHood
			]
		}
	]
} satisfies Guide;
