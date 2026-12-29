import {
	carOff,
	chocks,
	closeHood,
	coolantIsPoison,
	gloves,
	hotCoolant,
	jack,
	levelGround,
	lowerFront,
	neverOnAJack,
	openHood,
	orangeCables,
	outdoors,
	rags,
	raiseFront,
	stands,
	startsByItself,
	torqueWrench,
	underCoverOff,
	underCoverOn
} from './shared';
import type { Guide, View } from './types';

const plug: View = {
	camera: 'under-front',
	near: 'inverter-coolant-drain-plug',
	raised: 'front',
	off: ['under-cover'],
	highlight: ['inverter-coolant-drain-plug'],
	show: ['transaxle-drain-plug', 'transaxle-fill-plug', 'drain-plug'],
	ghost: ['transaxle']
};
const tank: View = {
	camera: 'bay',
	near: 'inverter-coolant-tank',
	open: ['hood'],
	highlight: ['inverter-coolant-tank'],
	show: ['inverter', 'orange-cables']
};

export default {
	id: 'inverter-coolant',
	title: 'Change the hybrid system’s coolant',
	items: ['inverter coolant replacement'],
	kind: 'job',
	what: 'The inverter and the electric motors have a cooling system of their own, apart from the engine’s.',
	minutes: [90, 150],
	level: 'hard',
	every: {
		text: 'Only the American schedule was found: first at 241,000 km (150,000 miles) or 15 years, then every 80,000 km (50,000 miles) or 5 years.',
		source: ['schedule-us']
	},
	warnings: [
		orangeCables,
		{
			level: 'danger',
			text: 'The tank is next to the inverter. Nothing on the inverter gets opened or unplugged for this, and no coolant goes over it.'
		},
		neverOnAJack,
		outdoors,
		hotCoolant,
		startsByItself,
		coolantIsPoison,
		{
			level: 'care',
			text: 'Driving with air in this system can damage the inverter. Get it all out before you drive.',
			source: ['rm-inverter-coolant']
		}
	],
	parts: [
		{
			name: 'Toyota Super Long Life Coolant, ready-mixed',
			spec: '2.7 l, and a bit to spare',
			source: ['om-eu#530', 'rm-inverter-coolant']
		},
		{ name: 'New gasket ring for the drain plug', source: ['rm-inverter-coolant'] }
	],
	tools: [
		jack,
		stands('2'),
		chocks,
		{ name: 'Hex socket', spec: '10 mm', source: ['rm-inverter-coolant'] },
		torqueWrench('for 39 Nm'),
		{ name: 'Tray with a scale' },
		{ name: 'Funnel, a clean one' },
		gloves,
		rags
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					...levelGround,
					do: 'Outdoors, park on hard, level ground. Press P and set the parking brake.'
				},
				{
					id: 'cold',
					do: 'Let the car cool down fully, best overnight.',
					warn: hotCoolant,
					source: ['rm-inverter-coolant']
				},
				carOff,
				openHood,
				...raiseFront,
				underCoverOff('front')
			]
		},
		{
			title: 'Out with the old',
			steps: [
				{
					id: 'cap-off',
					do: 'Take the cap off the hybrid system’s coolant tank, on the car’s left side.',
					view: tank,
					source: ['rm-inverter-coolant']
				},
				{
					id: 'plug-out',
					do: 'Put the tray under the coolant’s drain plug, and unscrew it.',
					detail:
						'Look twice before you turn: the transaxle’s oil plugs are close by and take the same tool.',
					expect: {
						good: 'Pink coolant runs out.',
						otherwise:
							'Reddish oil: that’s the transaxle’s. Close it at once, and don’t drive before its level is checked and topped up.'
					},
					guide: 'transaxle-level',
					view: { ...plug, move: { part: 'inverter-coolant-drain-plug', way: 'loosen' } },
					source: ['rm-inverter-coolant']
				},
				{
					id: 'measure',
					do: 'Let it all run out, and note how much it was.',
					detail: 'More than that has to go in again. Don’t reuse the old coolant.',
					source: ['rm-inverter-coolant']
				},
				{
					id: 'plug-in',
					do: 'Put a new gasket ring on the plug, and tighten it.',
					torque: { nm: 39, what: 'Coolant drain plug' },
					view: { ...plug, move: { part: 'inverter-coolant-drain-plug', way: 'tighten' } },
					source: ['rm-inverter-coolant']
				}
			]
		},
		{
			title: 'Back on the ground',
			steps: [
				{
					id: 'plug-dry',
					do: 'Wipe the plug and the metal around it dry, and check that nothing else is loose.',
					detail:
						'The rest is done with the car on its wheels, so nobody climbs into it on stands.',
					view: plug
				},
				underCoverOn('front'),
				...lowerFront
			]
		},
		{
			title: 'In with the new',
			steps: [
				{
					id: 'fill',
					do: 'Pour new coolant slowly into the tank, up to the F line.',
					view: tank,
					source: ['rm-inverter-coolant']
				},
				{
					id: 'bleed',
					do: 'Outdoors, with nobody under or in front of the car: hold the brake, turn it on to READY so that the pump runs, and turn it off.',
					detail: 'Stay in P, with the parking brake set.',
					warn: outdoors,
					source: ['rm-inverter-coolant']
				},
				{
					id: 'bleed-top-up',
					do: 'With the car off, top the tank up to F.',
					view: tank,
					source: ['rm-inverter-coolant']
				},
				{
					id: 'bleed-repeat',
					do: 'Repeat the last two steps until the air is out.',
					expect: {
						good: 'The pump gets quiet, the coolant moves evenly in the tank, and the level stays.',
						otherwise: 'A loud pump means air. Go on, and top up in between.'
					},
					source: ['rm-inverter-coolant']
				},
				{
					id: 'cap-on',
					do: 'Fill it to F one last time, and close the cap.',
					view: tank,
					source: ['rm-inverter-coolant']
				}
			]
		},
		{
			title: 'Finish',
			steps: [
				{
					id: 'leaks',
					do: 'With the car off, look under the front with a lamp, from the outside.',
					expect: {
						good: 'No pink drops on the ground or the cover.',
						otherwise: 'Don’t drive. The car has to go back on its stands, to check the drain plug.'
					},
					view: { camera: 'under-front', highlight: ['under-cover'] },
					source: ['rm-inverter-coolant']
				},
				closeHood,
				{
					id: 'after-drive',
					do: 'After the first drive, check the cold level again.',
					expect: { good: 'Between L and F.', otherwise: 'Top it up to F.' },
					guide: 'coolant-level',
					source: ['om-eu#385']
				},
				{ id: 'dispose', do: 'Take the old coolant to a recycling station. Never pour it out.' }
			]
		}
	]
} satisfies Guide;
