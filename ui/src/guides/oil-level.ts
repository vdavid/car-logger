import { openHood, closeHood, orangeCables, rags, startsByItself } from './shared';
import type { Guide } from './types';

export default {
	id: 'oil-level',
	title: 'Check the oil level',
	items: ['oil level check'],
	kind: 'check',
	what: 'Too little oil ruins the engine, and too much harms it too. A look at the dipstick tells.',
	minutes: [10, 15],
	level: 'light',
	warnings: [startsByItself, orangeCables],
	parts: [
		{
			name: 'Engine oil, in case it’s low',
			spec: 'SAE 0W-20, API SN or ILSAC',
			source: ['om-eu#528'],
			optional: true
		}
	],
	tools: [rags, { name: 'Funnel', optional: true }],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					id: 'warm-and-level',
					do: 'After a drive, park on level ground with the engine warm.',
					source: ['om-eu#381']
				},
				{
					id: 'wait',
					do: 'Turn the car off, take the key away, and wait more than 5 minutes.',
					detail: 'The oil needs that long to run back down.',
					source: ['om-eu#381']
				},
				openHood
			]
		},
		{
			title: 'Check',
			steps: [
				{
					id: 'wipe',
					do: 'Pull the dipstick out with a rag under its tip, and wipe it clean.',
					view: {
						camera: 'bay',
						near: 'oil-dipstick',
						open: ['hood'],
						highlight: ['oil-dipstick'],
						move: { part: 'oil-dipstick', way: 'up' }
					},
					source: ['om-eu#381']
				},
				{
					id: 'dip',
					do: 'Push it all the way in, and pull it out again.',
					detail: 'If the tip has bumps, they point toward the engine.',
					view: {
						camera: 'bay',
						near: 'oil-dipstick',
						open: ['hood'],
						highlight: ['oil-dipstick'],
						move: { part: 'oil-dipstick', way: 'down' }
					},
					source: ['om-eu#381']
				},
				{
					id: 'read',
					do: 'Look where the oil ends on the dipstick.',
					expect: {
						good: 'Between the two marks.',
						otherwise:
							'At or below the lower mark: add oil. From the lower to the upper mark it takes 1.5 l. Above the upper mark: some has to come out.'
					},
					source: ['om-eu#382', 'om-eu#383', 'om-eu#384']
				},
				{
					id: 'top-up',
					do: 'If it’s low, pour in a little oil at a time, and check again after each.',
					view: {
						camera: 'bay',
						near: 'oil-filler-cap',
						open: ['hood'],
						highlight: ['oil-filler-cap', 'oil-dipstick'],
						move: { part: 'oil-filler-cap', way: 'loosen' }
					},
					source: ['om-eu#383']
				}
			]
		},
		{
			title: 'Finish',
			steps: [
				{
					id: 'all-closed',
					do: 'Push the dipstick all the way in, and check that the oil cap is tight.',
					view: {
						camera: 'bay',
						near: 'oil-filler-cap',
						open: ['hood'],
						highlight: ['oil-dipstick', 'oil-filler-cap']
					}
				},
				closeHood
			]
		}
	]
} satisfies Guide;
