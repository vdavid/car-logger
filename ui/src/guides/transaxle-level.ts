import {
	carOff,
	chocks,
	gloves,
	jack,
	levelGround,
	lowerAll,
	rags,
	raiseAll,
	stands,
	torqueWrench,
	underCoverOff,
	underCoverOn
} from './shared';
import { under, warnings } from './transaxle';
import type { Guide } from './types';

export default {
	id: 'transaxle-level',
	title: 'Check the transmission oil',
	items: ['transmission oil level check', 'transaxle oil level check'],
	kind: 'check',
	what: 'The transmission holds the two electric motors, and its oil cools and lubricates them. There’s no dipstick, so you look in through the filler hole.',
	minutes: [60, 90],
	level: 'medium',
	warnings,
	parts: [
		{ name: 'New gasket ring for the filler plug', source: ['rm-transaxle-level'] },
		{ name: 'Toyota ATF WS, in case it’s low', source: ['om-eu#531'], optional: true }
	],
	tools: [
		jack,
		stands('4'),
		chocks,
		{ name: 'Spirit level' },
		{ name: 'Hex socket', spec: '10 mm', source: ['rm-transaxle-level'] },
		torqueWrench('for 39 Nm'),
		{ name: 'Tray' },
		{ name: 'Pump or syringe with a hose', optional: true },
		gloves,
		rags
	],
	sections: [
		{ title: 'Get under it', steps: [levelGround, carOff, ...raiseAll, underCoverOff('all')] },
		{
			title: 'Check',
			steps: [
				{
					id: 'fill-plug-out',
					do: 'Put the tray under the filler plug, the higher one on the transaxle’s side, and unscrew it.',
					view: {
						...under,
						near: 'transaxle-fill-plug',
						highlight: ['transaxle-fill-plug'],
						move: { part: 'transaxle-fill-plug', way: 'loosen' }
					},
					source: ['rm-transaxle-level']
				},
				{
					id: 'feel-level',
					do: 'Reach into the hole with a bent finger or a wire, and feel where the oil stands.',
					expect: {
						good: '0 to 10 mm below the lower edge of the hole. Nothing has to run out.',
						otherwise:
							'Lower: look for a leak, and add oil slowly. A stream that keeps running: the car isn’t level, or there’s too much in it. Let it run until it stops.'
					},
					view: { ...under, near: 'transaxle-fill-plug', highlight: ['transaxle-fill-plug'] },
					source: ['rm-transaxle-level']
				},
				{
					id: 'color',
					do: 'Look at the oil on your finger.',
					expect: {
						good: 'Reddish and clear.',
						otherwise: 'Dark brown or with a burnt smell: plan to change it.'
					},
					guide: 'transaxle-change'
				},
				{
					id: 'fill-plug-in',
					do: 'Put a new gasket ring on the plug, screw it in by hand, and tighten it.',
					torque: { nm: 39, what: 'Filler plug' },
					view: {
						...under,
						near: 'transaxle-fill-plug',
						highlight: ['transaxle-fill-plug'],
						move: { part: 'transaxle-fill-plug', way: 'tighten' }
					},
					source: ['rm-transaxle-level']
				}
			]
		},
		{ title: 'Finish', steps: [underCoverOn('all'), ...lowerAll] }
	]
} satisfies Guide;
