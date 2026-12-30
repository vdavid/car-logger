import {
	carOff,
	chocks,
	closeHood,
	gloves,
	jack,
	levelGround,
	lowerFront,
	neverOnAJack,
	oilOnSkin,
	openHood,
	orangeCables,
	outdoors,
	rags,
	raiseFront,
	stands,
	startsByItself,
	torqueWrench
} from './shared';
import type { Guide } from './types';

export default {
	id: 'oil-change',
	title: 'Change the oil and its filter',
	items: ['oil change'],
	kind: 'job',
	what: 'Fresh oil and a new filter keep the engine from wearing out.',
	minutes: [60, 90],
	level: 'medium',
	warnings: [
		neverOnAJack,
		{
			level: 'danger',
			text: 'After a drive, the oil and the exhaust are hot enough to burn you. Let the car cool down first.',
			source: ['om-eu#374']
		},
		outdoors,
		startsByItself,
		orangeCables,
		oilOnSkin
	],
	parts: [
		{
			name: 'Engine oil',
			spec: '4.2 l with a new filter. SAE 0W-20, API SN or ILSAC',
			source: ['om-eu#527', 'om-eu#528']
		},
		{
			name: 'Oil filter',
			spec: 'the same kind as the one on the car: a metal can that screws on, or an insert in a plastic cap',
			source: ['rm-oil-2019']
		},
		{ name: 'New gasket ring for the drain plug', source: ['rm-oil'] }
	],
	tools: [
		jack,
		stands('2'),
		chocks,
		{ name: 'Socket for the drain plug', spec: '14 mm', source: ['this-car'] },
		{
			name: 'Cap wrench for the oil filter',
			spec: '14 edges, turned by a 27 mm socket',
			source: ['this-car']
		},
		torqueWrench('for 37 Nm'),
		{ name: 'Tray for the old oil', spec: 'for 5 l or more' },
		{ name: 'Funnel' },
		{ name: 'Pry tool for plastic clips' },
		gloves,
		rags
	],
	lookUp: [
		'The torque for the metal oil filter on this car: only the 2019 Prius’s manual has one. What’s printed on the filter counts.'
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					...levelGround,
					do: 'Outdoors, park on hard, level ground. Press P and set the parking brake.'
				},
				carOff,
				{
					id: 'cool',
					do: 'After a drive, let the car cool for two hours or more.',
					detail:
						'That’s our own judgment, not Toyota’s. Slightly warm oil runs out best, but it mustn’t burn you.'
				},
				openHood,
				{
					id: 'cap-loose',
					do: 'Take off the oil cap, so that air gets in while the oil runs out.',
					view: {
						camera: 'bay',
						near: 'oil-filler-cap',
						open: ['hood'],
						highlight: ['oil-filler-cap'],
						move: { part: 'oil-filler-cap', way: 'loosen' }
					},
					source: ['rm-oil']
				},
				...raiseFront,
				{
					id: 'flap-open',
					do: 'From the front, undo the plastic clips of the flap under the engine, and fold it down.',
					detail: 'On this car there are three. The filter and the drain plug are behind it.',
					view: {
						camera: 'under-front',
						near: 'under-cover-flap',
						raised: 'front',
						highlight: ['under-cover-flap'],
						move: { part: 'under-cover-flap', way: 'down' }
					},
					source: ['this-car']
				}
			]
		},
		{
			title: 'Drain the oil',
			steps: [
				{
					id: 'plug-out',
					do: 'Touch the oil pan. If it’s not too hot to keep your hand on, put the tray under the drain plug, and unscrew it.',
					detail:
						'Turn the last bit by hand and pull it away quickly. The oil shoots out sideways at first.',
					view: {
						camera: 'under-front',
						near: 'drain-plug',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['drain-plug'],
						show: ['oil-filter'],
						move: { part: 'drain-plug', way: 'loosen' }
					},
					source: ['rm-oil']
				},
				{
					id: 'drip',
					do: 'Let it run until it only drips. Meanwhile, wipe the plug clean.'
				},
				{
					id: 'plug-in',
					do: 'Put a new gasket ring on the plug, screw it in by hand, and tighten it.',
					torque: { nm: 37, what: 'Drain plug' },
					warn: {
						level: 'care',
						text: 'It has to turn in easily by hand. If it doesn’t, take it out and start again, or it ruins the thread.'
					},
					view: {
						camera: 'under-front',
						near: 'drain-plug',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['drain-plug'],
						move: { part: 'drain-plug', way: 'tighten' }
					},
					source: ['rm-oil', 'rm-oil-2019']
				}
			]
		},
		{
			title: 'Change the filter',
			steps: [
				{
					id: 'filter-kind',
					do: 'Look at the filter: is it a metal can, or a black plastic cap?',
					expect: {
						good: 'One closed, painted metal can that comes off whole. The next steps are for that.',
						otherwise:
							'A black plastic cap with ribs, and a paper insert inside. The next steps aren’t for that: it needs a new O-ring, and on the American car its cap takes 25 Nm. Look its steps up first, or leave it to a shop.'
					},
					view: {
						camera: 'under-front',
						near: 'oil-filter',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['oil-filter']
					},
					source: ['rm-oil-2019', 'rm-oil']
				},
				{
					id: 'filter-off',
					do: 'Move the tray under the filter, and unscrew it with the cap wrench.',
					detail:
						'Push the wrench on fully straight, or it slips and crushes the can. The filter is still full of oil.',
					view: {
						camera: 'under-front',
						near: 'oil-filter',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['oil-filter'],
						move: { part: 'oil-filter', way: 'loosen' }
					},
					source: ['rm-oil-2019']
				},
				{
					id: 'old-ring',
					do: 'Check that the old rubber ring came off with the filter, and wipe the seat on the engine clean.',
					expect: {
						good: 'The ring is on the old filter, and the seat is bare metal.',
						otherwise: 'Pick the ring off the engine. Two rings on top of each other leak badly.'
					},
					source: ['rm-oil-2019']
				},
				{
					id: 'filter-oil',
					do: 'Rub a little new oil on the new filter’s rubber ring.',
					source: ['rm-oil-2019']
				},
				{
					id: 'filter-on',
					do: 'Screw the new filter on by hand until the ring touches. Then tighten it as printed on the filter or its box.',
					detail:
						'Nothing printed? Toyota’s American manual for the same engine in the 2019 Prius says another 3/4 of a turn, or 17.5 Nm. That isn’t confirmed for this car. Don’t use the cap wrench to go further.',
					view: {
						camera: 'under-front',
						near: 'oil-filter',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['oil-filter'],
						move: { part: 'oil-filter', way: 'tighten' }
					},
					source: ['rm-oil-2019']
				}
			]
		},
		{
			title: 'Fill it up',
			steps: [
				{
					id: 'fill',
					do: 'Pour in new oil through the funnel. Stop a bit short of 4.2 l, and close the cap.',
					detail: 'Some of the old oil always stays inside, so the dipstick has the last word.',
					view: {
						camera: 'bay',
						near: 'oil-filler-cap',
						open: ['hood'],
						raised: 'front',
						highlight: ['oil-filler-cap']
					},
					source: ['om-eu#527', 'rm-oil']
				},
				{
					id: 'run',
					do: 'Outdoors, with nobody under or in front of the car: turn it on until the engine has run for a minute. Then turn it off.',
					detail:
						'Push against the car first: it has to stand steady on its stands. Get in and out gently. The car is on its stands, so stay in P and don’t touch the gas pedal. The oil warning has to go out within a few seconds.',
					expect: {
						good: 'No oil warning, and an even sound.',
						otherwise: 'Turn it off at once, and look for the reason.'
					},
					view: { camera: 'front-left', raised: 'front' },
					warn: outdoors,
					source: ['rm-oil']
				},
				{
					id: 'leaks',
					do: 'With the car off and the key away, look at the filter and the drain plug with a lamp.',
					expect: {
						good: 'Both are dry.',
						otherwise:
							'The drain plug: check its torque. The filter: turn it a little further by hand. Wipe, and run it again.'
					},
					view: {
						camera: 'under-front',
						near: 'drain-plug',
						raised: 'front',
						off: ['under-cover-flap'],
						highlight: ['drain-plug', 'oil-filter']
					},
					source: ['rm-oil']
				}
			]
		},
		{
			title: 'Finish',
			steps: [
				{
					id: 'flap-close',
					do: 'Fold the flap up and push its clips back in.',
					view: {
						camera: 'under-front',
						near: 'under-cover-flap',
						raised: 'front',
						highlight: ['under-cover-flap'],
						move: { part: 'under-cover-flap', way: 'up' }
					}
				},
				...lowerFront,
				{
					id: 'level',
					do: 'On level ground, wait more than 5 minutes with the engine off, and check the dipstick.',
					expect: {
						good: 'Close to the upper mark, and not above it.',
						otherwise: 'Top up a little.'
					},
					guide: 'oil-level',
					view: {
						camera: 'bay',
						near: 'oil-dipstick',
						open: ['hood'],
						highlight: ['oil-dipstick']
					},
					source: ['om-eu#381', 'om-eu#527']
				},
				closeHood,
				{
					id: 'dispose',
					do: 'Take the old oil and the filter to a recycling station.',
					source: ['om-eu#384']
				}
			]
		}
	]
} satisfies Guide;
