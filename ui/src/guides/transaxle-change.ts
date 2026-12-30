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
	id: 'transaxle-change',
	title: 'Change the transmission oil',
	items: ['transmission oil replacement', 'transaxle oil replacement'],
	kind: 'job',
	what: 'The oil in the transmission cools and lubricates the two electric motors and their gears.',
	minutes: [90, 150],
	level: 'medium',
	every: {
		text: 'Only the American schedule was found. It asks for a change every 97,000 km (60,000 miles) on cars that tow, carry a roof box, or drive heavily loaded, and has no interval for others.',
		source: ['schedule-us']
	},
	warnings: [
		...warnings,
		{
			level: 'care',
			text: 'Open the filler plug before the drain plug. If the filler is stuck, you still have oil in it.'
		}
	],
	parts: [
		{
			name: 'Toyota ATF WS',
			spec: 'about 3.4 l for one change. Toyota’s full way rinses it twice first, and takes three times that',
			source: ['om-eu#531', 'rm-transaxle-level', 'rm-transaxle-change']
		},
		{ name: 'New gasket rings for both plugs', spec: '2', source: ['rm-transaxle-level'] }
	],
	tools: [
		jack,
		stands('4'),
		chocks,
		{ name: 'Spirit level' },
		{ name: 'Hex socket', spec: '10 mm', source: ['rm-transaxle-level'] },
		torqueWrench('for 39 Nm'),
		{ name: 'Tray with a scale, for the old oil' },
		{ name: 'Pump with a hose that reaches the filler hole' },
		gloves,
		rags
	],
	sections: [
		{ title: 'Get under it', steps: [levelGround, carOff, ...raiseAll, underCoverOff('all')] },
		{
			title: 'Out with the old',
			steps: [
				{
					id: 'fill-plug-out',
					do: 'With the new oil and the pump at hand, unscrew the filler plug, the higher one on the transaxle’s side.',
					view: {
						...under,
						near: 'transaxle-fill-plug',
						highlight: ['transaxle-fill-plug'],
						move: { part: 'transaxle-fill-plug', way: 'loosen' }
					},
					source: ['rm-transaxle-level']
				},
				{
					id: 'drain-plug-out',
					do: 'Put the tray under the drain plug at the bottom, and unscrew it.',
					view: {
						...under,
						near: 'transaxle-drain-plug',
						highlight: ['transaxle-drain-plug'],
						move: { part: 'transaxle-drain-plug', way: 'loosen' }
					},
					source: ['rm-transaxle-level']
				},
				{
					id: 'look',
					do: 'Let it run until it only drips. Look at the oil and at how much it was.',
					expect: {
						good: 'About 3.4 l, reddish to brown, without metal bits.',
						otherwise: 'Shiny flakes or chips: have a shop look at it before you drive on.'
					},
					source: ['om-eu#531', 'rm-transaxle-level']
				},
				{
					id: 'drain-plug-in',
					do: 'Wipe the drain plug, put a new gasket ring on, and tighten it.',
					torque: { nm: 39, what: 'Drain plug' },
					view: {
						...under,
						near: 'transaxle-drain-plug',
						highlight: ['transaxle-drain-plug'],
						move: { part: 'transaxle-drain-plug', way: 'tighten' }
					},
					source: ['rm-transaxle-level']
				}
			]
		},
		{
			title: 'In with the new',
			steps: [
				{
					id: 'fill',
					do: 'Push the hose well into the filler hole, and pump the new oil in slowly.',
					detail: 'Pumped fast, it bounces back out and looks full too early.',
					view: { ...under, near: 'transaxle-fill-plug', highlight: ['transaxle-fill-plug'] },
					source: ['rm-transaxle-level']
				},
				{
					id: 'settle',
					do: 'Stop when it reaches the hole. Wait 30 seconds, then feel the level.',
					expect: {
						good: '0 to 10 mm below the lower edge of the hole.',
						otherwise: 'Add a little, or let the extra run out.'
					},
					source: ['rm-transaxle-level']
				},
				{
					id: 'fill-plug-in',
					do: 'Put a new gasket ring on the filler plug, and tighten it.',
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
		{
			title: 'Finish',
			steps: [
				underCoverOn('all'),
				...lowerAll,
				{
					id: 'recheck',
					do: 'After a drive, check the level once more, and look for drips.',
					guide: 'transaxle-level',
					source: ['rm-transaxle-level']
				},
				{ id: 'dispose', do: 'Take the old oil to a recycling station.' }
			]
		}
	]
} satisfies Guide;
