import {
	closeHood,
	coolantIsPoison,
	hotCoolant,
	openHood,
	orangeCables,
	startsByItself
} from './shared';
import type { Guide } from './types';

export default {
	id: 'coolant-level',
	title: 'Check both coolants',
	items: ['check antifreeze level', 'coolant level check', 'antifreeze level check'],
	kind: 'check',
	what: 'The car has two separate cooling systems with a tank each: one for the engine, one for the hybrid’s electronics.',
	minutes: [5, 10],
	level: 'light',
	warnings: [hotCoolant, startsByItself, orangeCables, coolantIsPoison],
	parts: [
		{
			name: 'Coolant, in case it’s low',
			spec: 'Toyota Super Long Life Coolant, ready-mixed, good to −35 °C',
			source: ['om-eu#386', 'om-eu#530'],
			optional: true
		}
	],
	tools: [{ name: 'Lamp' }, { name: 'Funnel', optional: true }],
	sections: [
		{
			title: 'Check',
			steps: [
				{
					id: 'cold',
					do: 'Start with a cold car on level ground, best in the morning. It’s off, and the key is away.',
					detail: 'The levels only count when it’s cold.',
					source: ['om-eu#385']
				},
				openHood,
				{
					id: 'engine-tank',
					do: 'Look at the engine’s tank, on the car’s right side.',
					detail: 'That’s on your left when you stand in front of the car.',
					expect: {
						good: 'Between LOW and FULL.',
						otherwise: 'At or below LOW: add coolant up to FULL.'
					},
					view: {
						camera: 'bay',
						near: 'engine-coolant-tank',
						open: ['hood'],
						highlight: ['engine-coolant-tank']
					},
					source: ['om-eu#379', 'om-eu#385']
				},
				{
					id: 'inverter-tank',
					do: 'Look at the hybrid system’s tank, on the car’s left side by the inverter.',
					expect: {
						good: 'Between L and F.',
						otherwise: 'At or below L: add coolant up to F.'
					},
					view: {
						camera: 'bay',
						near: 'inverter-coolant-tank',
						open: ['hood'],
						highlight: ['inverter-coolant-tank'],
						show: ['inverter', 'orange-cables']
					},
					source: ['om-eu#379', 'om-eu#385']
				},
				{
					id: 'look-inside',
					do: 'Look at the color of both.',
					expect: {
						good: 'Clear and pink.',
						otherwise: 'Rusty, brown, or oily: have it checked before a long drive.'
					},
					view: {
						camera: 'bay',
						open: ['hood'],
						highlight: ['engine-coolant-tank', 'inverter-coolant-tank']
					}
				},
				{
					id: 'top-up',
					do: 'If one is low, open its cap with the system cold, and top it up.',
					detail:
						'Use ready-mixed coolant. Plain water is only for an emergency, and if a lot of it went in, have the mix checked.',
					warn: hotCoolant,
					source: ['om-eu#385', 'om-eu#386']
				},
				{
					id: 'again',
					do: 'If you had to top up, look again after a few days.',
					expect: {
						good: 'The level stays.',
						otherwise:
							'It leaks somewhere. Look at the radiator, the hoses, the drain tap, and the caps, and have it tested.'
					},
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'radiator',
						highlight: ['radiator', 'radiator-hoses', 'radiator-drain-cock']
					},
					source: ['om-eu#386']
				},
				closeHood
			]
		}
	]
} satisfies Guide;
