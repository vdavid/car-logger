import {
	boxesBack,
	carOff,
	closeHood,
	minusOff,
	minusOn,
	openHood,
	orangeCables,
	outdoors,
	reachBattery,
	startsByItself
} from './shared';
import type { Guide, View } from './types';

/** The way in is clear: wipers, cowl, and tray are off. */
const clear: View = {
	camera: 'bay',
	open: ['hood'],
	off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor', 'cowl-brace', 'cowl-tray'],
	show: ['engine']
};
const atPlugs: View = {
	...clear,
	near: 'spark-plug',
	off: [...clear.off!, 'engine-cover'],
	ghost: ['engine']
};

export default {
	id: 'spark-plugs',
	title: 'Change the spark plugs',
	items: ['spark plug replacement', 'spark plugs'],
	kind: 'job',
	what: 'Worn plugs cost fuel and make the engine stumble. The plugs are at the back of the engine, so the wipers and the metal under them have to come off first.',
	minutes: [90, 180],
	level: 'hard',
	every: {
		text: 'Only the American schedule was found: 193,000 km (120,000 miles) or 12 years.',
		source: ['schedule-us']
	},
	warnings: [
		orangeCables,
		startsByItself,
		outdoors,
		{
			level: 'care',
			text: 'Only on a cold engine, best left overnight. In a warm head, the threads can come out with the plugs.'
		},
		{
			level: 'care',
			text: 'If a plug won’t budge, stop and take the car to a shop. A torn thread is far more expensive than their time.'
		}
	],
	parts: [
		{
			name: 'Spark plugs',
			spec: '4, Denso SC20HR11 or SC16HR11 (iridium)',
			source: ['om-eu#530']
		}
	],
	tools: [
		{
			name: 'Spark plug socket, thin and long, with a magnet or rubber inside',
			spec: '14 mm',
			source: ['rm-plugs-in']
		},
		{ name: 'Long extension' },
		{ name: 'Sockets', spec: '10 mm and 14 mm', source: ['this-car'] },
		{
			name: 'Torque wrench',
			spec: 'from 5.5 to 23 Nm. A big one that starts at 20 Nm hardly clicks down there',
			source: ['rm-plugs-in', 'rm-wipers-in']
		},
		{ name: 'Vacuum cleaner or compressed air' },
		{ name: 'Masking tape, a marker, and a towel' },
		{ name: 'Feeler gauge', optional: true }
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					id: 'cold',
					do: 'Start with a cold engine, on a dry day above freezing.',
					detail: 'Cold plastic clips snap.'
				},
				{
					id: 'mark-wipers',
					do: 'Check that the wipers are parked, and mark where the blades lie with tape on the glass.',
					view: { camera: 'front', highlight: ['wiper-left', 'wiper-right'] }
				},
				carOff,
				reachBattery,
				minusOff,
				openHood
			]
		},
		{
			title: 'Clear the way',
			steps: [
				{
					id: 'arms-off',
					do: 'Pry the caps off the wiper arms, undo the nuts, and lift the arms off.',
					detail:
						'One nut on each arm. (The American car has two on the other side.) Wrap the screwdriver’s tip in tape.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'wiper-left',
						highlight: ['wiper-left', 'wiper-right'],
						move: { part: 'wiper-left', way: 'up' }
					},
					source: ['rm-wipers-out']
				},
				{
					id: 'cowl-off',
					do: 'Take off the two end pieces and the two clips. Release the claws along the front, and slide the plastic cover away from the windshield.',
					warn: {
						level: 'care',
						text: 'Slide it, don’t pull it up: its clips hold the edge of the windshield, which can crack.'
					},
					detail: 'Then lay a towel over the bare edge of the glass.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-cover',
						off: ['wiper-left', 'wiper-right'],
						highlight: ['cowl-cover'],
						move: { part: 'cowl-cover', way: 'forward' }
					},
					source: ['rm-wipers-out']
				},
				{
					id: 'motor-off',
					do: 'Unplug the wiper motor, undo its bolts, and slide it out of its rubber mount. The European parts list has 2 bolts, the American manual 4.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'wiper-motor',
						off: ['wiper-left', 'wiper-right', 'cowl-cover'],
						highlight: ['wiper-motor'],
						move: { part: 'wiper-motor', way: 'up' }
					},
					source: ['rm-wipers-out']
				},
				{
					id: 'brace-off',
					do: 'Undo the 3 bolts of the metal brace on the car’s left side, and take it out.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-brace',
						off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor'],
						highlight: ['cowl-brace'],
						move: { part: 'cowl-brace', way: 'up' }
					},
					source: ['rm-cowl-out']
				},
				{
					id: 'tray-free',
					do: 'Free the cables from the metal tray. Then open the claw of the rubber seal and the claw of the air guide on it, and bend both aside.',
					detail: 'The tray hangs on those two claws even when all its bolts are out.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-tray',
						off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor', 'cowl-brace'],
						highlight: ['cowl-tray'],
						show: ['orange-cables']
					},
					source: ['rm-cowl-out']
				},
				{
					id: 'tray-off',
					do: 'Undo the metal tray’s bolts, and lift it out. The European parts list has 8, the American manual 9.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-tray',
						off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor', 'cowl-brace'],
						highlight: ['cowl-tray'],
						show: ['orange-cables'],
						move: { part: 'cowl-tray', way: 'up' }
					},
					source: ['rm-cowl-out']
				},
				{
					id: 'vacuum',
					do: 'Vacuum up leaves and grit now, before anything is open.'
				},
				{
					id: 'cover-off',
					do: 'Pull the plastic cover off the engine, straight up.',
					view: {
						...clear,
						near: 'engine-cover',
						highlight: ['engine-cover'],
						move: { part: 'engine-cover', way: 'up' }
					},
					source: ['rm-plugs-out']
				}
			]
		},
		{
			title: 'Change the plugs, one cylinder at a time',
			steps: [
				{
					id: 'cylinders',
					each: [
						{ id: '1', name: 'First, on the car’s right' },
						{ id: '2', name: 'Second' },
						{ id: '3', name: 'Third' },
						{ id: '4', name: 'Fourth, on the car’s left' }
					],
					steps: [
						{
							id: 'coil-off',
							do: 'Unplug the coil, undo its bolt, and pull it straight up.',
							detail:
								'Press the plug’s tab and pull at the plug, never at the cable: old plastic is brittle.',
							view: {
								...atPlugs,
								highlight: ['ignition-coil'],
								move: { part: 'ignition-coil', way: 'up' }
							},
							source: ['rm-plugs-out']
						},
						{
							id: 'clean-hole',
							do: 'Blow or vacuum the hole clean, so that nothing falls into the engine.'
						},
						{
							id: 'plug-out',
							do: 'Unscrew the plug by hand with the long socket, and lift it out.',
							detail: 'If it binds, turn it back in a bit, then out again.',
							warn: {
								level: 'care',
								text: 'No power tools. If it doesn’t move with normal force, stop here.'
							},
							view: {
								...atPlugs,
								highlight: ['spark-plug'],
								move: { part: 'spark-plug', way: 'loosen' }
							},
							source: ['rm-plugs-out']
						},
						{
							id: 'plug-look',
							do: 'Look at the old plug’s tip, and lay it down in order.',
							expect: {
								good: 'Dry, light tan or gray.',
								otherwise:
									'Oily: oil gets in. Black and dry: too much fuel, or many short trips. One much cleaner than the rest: maybe coolant gets in. A gap over 1.3 mm is worn out.'
							},
							source: ['rm-plugs-spec']
						},
						{
							id: 'plug-in',
							do: 'Lower the new plug in gently, and screw it in by hand all the way.',
							detail: 'Don’t touch or adjust its gap. It’s right from the factory, about 1.1 mm.',
							warn: {
								level: 'care',
								text: 'If it resists early, it’s crooked. Take it out and start again.'
							},
							view: {
								...atPlugs,
								highlight: ['spark-plug'],
								move: { part: 'spark-plug', way: 'down' }
							},
							source: ['om-eu#530', 'rm-plugs-spec']
						},
						{
							id: 'plug-tight',
							do: 'Tighten the plug.',
							torque: { nm: 20, what: 'Spark plug' },
							view: {
								...atPlugs,
								highlight: ['spark-plug'],
								move: { part: 'spark-plug', way: 'tighten' }
							},
							source: ['rm-plugs-in']
						},
						{
							id: 'coil-on',
							do: 'Push the coil back on, tighten its bolt, and click its plug in.',
							torque: { nm: 10, what: 'Ignition coil bolt' },
							view: {
								...atPlugs,
								highlight: ['ignition-coil'],
								move: { part: 'ignition-coil', way: 'down' }
							},
							source: ['rm-plugs-in']
						}
					]
				}
			]
		},
		{
			title: 'Put it back',
			steps: [
				{
					id: 'cover-on',
					do: 'Press the plastic cover back onto the engine.',
					view: { ...clear, near: 'engine-cover', highlight: ['engine-cover'] }
				},
				{
					id: 'tray-on',
					do: 'Bolt the metal tray back in. Bend the air guide and the seal back into their claws, and clip the cables on.',
					torque: { nm: 12, what: 'Tray bolts' },
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-tray',
						off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor', 'cowl-brace'],
						highlight: ['cowl-tray'],
						move: { part: 'cowl-tray', way: 'down' }
					},
					source: ['rm-cowl-in']
				},
				{
					id: 'brace-on',
					do: 'Bolt the brace on the left back in.',
					torque: { nm: 12, what: 'Brace, 3 bolts' },
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-brace',
						off: ['wiper-left', 'wiper-right', 'cowl-cover', 'wiper-motor'],
						highlight: ['cowl-brace']
					},
					source: ['rm-cowl-in']
				},
				{
					id: 'motor-on',
					do: 'Push the wiper motor into its rubber mount, bolt it down, and plug it in.',
					torque: { nm: 5.5, what: 'Wiper motor bolts. That’s barely more than snug' },
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'wiper-motor',
						off: ['wiper-left', 'wiper-right', 'cowl-cover'],
						highlight: ['wiper-motor']
					},
					source: ['rm-wipers-in']
				},
				{
					id: 'cowl-on',
					do: 'Slide the plastic cover back under the glass, and close its claws, clips, and end pieces.',
					view: {
						camera: 'bay',
						open: ['hood'],
						near: 'cowl-cover',
						off: ['wiper-left', 'wiper-right'],
						highlight: ['cowl-cover'],
						move: { part: 'cowl-cover', way: 'back' }
					},
					source: ['rm-wipers-in']
				},
				minusOn,
				boxesBack,
				{
					id: 'motor-park',
					do: 'Without the arms on, run the wipers once and let them stop by themselves. Then turn the car off.',
					detail:
						'Two presses on POWER without the brake are enough for that. Now the motor stands in its resting place.',
					warn: startsByItself,
					source: ['rm-wipers-in']
				},
				{
					id: 'arms-on',
					do: 'Put the arms on so that the blades lie at the tape marks, and tighten the nuts.',
					detail: 'Hold the arm still while you tighten.',
					torque: { nm: 23, what: 'Wiper arm nuts' },
					view: {
						camera: 'front',
						near: 'wiper-left',
						highlight: ['wiper-left', 'wiper-right'],
						move: { part: 'wiper-left', way: 'down' }
					},
					source: ['rm-wipers-in']
				},
				closeHood
			]
		},
		{
			title: 'Try it',
			steps: [
				{
					id: 'run',
					do: 'Outdoors, turn the car on and let the engine run.',
					warn: outdoors,
					expect: {
						good: 'It runs evenly, and no warning lights up.',
						otherwise: 'Turn it off, and check that every coil is plugged in all the way.'
					}
				},
				{
					id: 'wipe',
					do: 'Run the wipers with washer fluid.',
					expect: {
						good: 'They wipe without touching each other or the frame.',
						otherwise: 'Take the arm off and turn it by a tooth.'
					},
					source: ['rm-wipers-in']
				}
			]
		}
	]
} satisfies Guide;
