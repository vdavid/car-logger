import {
	bootBattery,
	boxesBack,
	chocks,
	closeHood,
	jack,
	levelGround,
	neverOnAJack,
	nutSeat,
	outdoors,
	reachBattery,
	stands,
	torqueWrench
} from './shared';
import type { Guide, View } from './types';

const tank: View = {
	camera: 'bay',
	near: 'brake-fluid-tank',
	open: ['hood'],
	ghost: ['cowl-cover'],
	highlight: ['brake-fluid-tank']
};
const corner: View = { camera: 'rear-left', raised: 'rear', off: ['wheel-rl', 'wheel-rr'] };

export default {
	id: 'rear-brakes',
	title: 'Clean or replace the rear brakes',
	// Not a task of its own in the CRM: the checks lead here.
	items: [],
	kind: 'job',
	what: 'Pads, discs, and the pins that the calipers slide on. No brake line gets opened, so no air gets in.',
	minutes: [150, 300],
	level: 'hard',
	warnings: [
		{
			level: 'danger',
			text: 'Your brakes depend on this work, and it isn’t one to learn brakes on. Do it only if you’ve done brakes before, or with someone who has. Not sure about a step? Stop, and let a shop do it.'
		},
		{
			level: 'danger',
			text: 'The car can build up brake pressure by itself, even when it’s off: a door or the pedal is enough. It can crush fingers. So the brake system gets switched off first.',
			source: ['rm-rear-brake-out']
		},
		neverOnAJack,
		outdoors,
		{
			level: 'care',
			text: 'Brake fluid eats paint and hurts eyes. Rinse spills with water at once.',
			source: ['om-eu#374']
		},
		{
			level: 'care',
			text: 'No grease or oil on the discs and the pads’ faces.',
			source: ['rm-rear-brake-in']
		},
		{
			level: 'care',
			text: 'Brake dust is bad for your lungs. Wear a mask, and don’t blow it around.'
		}
	],
	parts: [
		{
			name: 'Rear pads, for both sides',
			spec: 'if the lining gets close to 1 mm, the American car’s limit, or is cracked. The rear pads changed in December 2018, so say when the car was built',
			source: ['rm-rear-brake-check'],
			optional: true
		},
		{
			name: 'Rear discs, both',
			spec: '12 mm thick when new, 10.5 mm at the least, or what’s stamped on them',
			source: ['toyota-uk-2020', 'brembo', 'rm-rear-brake-check'],
			optional: true
		},
		{
			name: 'Grease for the slide pins',
			spec: 'Toyota names a lithium soap base glycol grease. It has to be safe for rubber',
			source: ['rm-rear-brake-in']
		},
		{ name: 'Disc brake grease, for the backs of the pads', source: ['rm-rear-brake-in'] },
		{
			name: 'New rubber bushings and boots for the slide pins',
			spec: 'Toyota fits new ones each time the pins come out',
			source: ['rm-rear-brake-in']
		},
		{ name: 'Brake cleaner' },
		{
			name: 'Brake fluid, to fill the tank up again',
			spec: 'DOT 3 or DOT 4, from a bottle that was never opened',
			source: ['om-eu#532']
		}
	],
	tools: [
		jack,
		stands('2'),
		chocks,
		{ name: 'Socket for the caliper and its bracket', spec: '14 mm', source: ['this-car'] },
		{ name: 'Thin wrench to hold the slide pins', spec: '17 mm', source: ['this-car'] },
		{ name: 'Deep socket for the wheel nuts', spec: '21 mm', source: ['this-car'] },
		torqueWrench('from 27 to 103 Nm'),
		{ name: 'Tool to push the pistons back' },
		{ name: 'Clean syringe with a hose, for the brake fluid tank' },
		{ name: 'Flat screwdriver, for the parking brake’s adjuster' },
		{ name: 'Wire brush' },
		{ name: 'Strap or hook to hang up the caliper' },
		{ name: 'Safety glasses, a dust mask, and gloves' }
	],
	lookUp: [
		'The torque of the caliper’s two bolts on this car. The step has the American car’s number, for another caliper. Cars built from December 2018 on have a new one, with other pins. Ask a Toyota workshop for the number before you start.',
		'A document with the torque of the bracket for this car. The step’s number is from the American car too, but the bolts are the same part, so it’s likely right.',
		'How thin these pads may get. The American car’s limit is in the steps, and it has other pads.'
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
					id: 'chock-front',
					do: 'Chock both front wheels, in front and behind.',
					view: { camera: 'front-left', highlight: ['wheel-fl', 'wheel-fr'] },
					source: ['rm-lifting']
				},
				{
					id: 'open-all',
					do: 'Open the hood and the tailgate now, and get everything you need out of the car.',
					detail: 'After the next step, no door opens until the battery is off.',
					view: { camera: 'rear-left', open: ['hood', 'tailgate'], highlight: ['hood'] }
				},
				{
					id: 'off-and-wait',
					do: 'Turn the car off, close the doors, take the key away, and wait 2 minutes or more.',
					source: ['rm-cowl-out']
				},
				{
					id: 'level-plug',
					do: 'Unplug the small connector on the brake fluid tank.',
					detail:
						'It’s the level switch, under the small cover below the windshield. Without it, the brake system stays off.',
					view: {
						camera: 'bay',
						near: 'brake-fluid-tank',
						open: ['hood'],
						ghost: ['cowl-cover'],
						highlight: ['brake-fluid-tank']
					},
					source: ['rm-cowl-out']
				},
				reachBattery,
				{
					id: 'minus-off',
					do: 'Take the clamp off the battery’s minus pole, and tuck it away.',
					detail: 'Leave the tailgate open: without the battery its lock doesn’t work.',
					warn: {
						level: 'danger',
						text: 'Undo it at the battery, not at the body. It could touch the plus pole.',
						source: ['om-eu#392']
					},
					view: {
						...bootBattery,
						highlight: ['battery-12v-minus'],
						move: { part: 'battery-12v-minus', way: 'up' }
					},
					source: ['rm-rear-brake-out']
				},
				{
					id: 'pump-out',
					do: 'Now press the brake pedal 40 times or more, until it doesn’t go down any further.',
					detail: 'It lets the stored pressure out.',
					view: { camera: 'cabin', near: 'brake-pedal', highlight: ['brake-pedal'] },
					source: ['rm-cowl-out']
				},
				{
					id: 'fluid-room',
					do: 'Look at the brake fluid tank. If it’s near MAX, take some out with the clean syringe.',
					detail:
						'Pumping the pedal sent fluid back into it, and pushing the pistons back sends more. It mustn’t run over.',
					expect: {
						good: 'Clearly below MAX, and not under MIN.',
						otherwise: 'Take a little more out.'
					},
					view: tank,
					source: ['rm-cowl-out', 'rm-brake-bleeding']
				},
				{
					id: 'nuts-loose',
					do: 'Loosen the rear wheels’ nuts by one turn.',
					view: { camera: 'rear-left', near: 'wheel-rl', highlight: ['wheel-nuts'] },
					source: ['om-eu#482']
				},
				{
					id: 'parking-brake-off',
					do: 'Release the parking brake: its shoes hold the discs from the inside.',
					detail: 'The chocks and P hold the car. Do it now: nobody climbs in once it’s on stands.',
					view: {
						camera: 'cabin',
						near: 'parking-brake-pedal',
						highlight: ['parking-brake-pedal']
					},
					source: ['rm-rear-brake-out', 'rm-cowl-out']
				},
				{
					id: 'jack-rear',
					do: 'Lift the rear with the floor jack, at the rear jack point in the middle.',
					detail: 'Never lift at the rear suspension.',
					warn: neverOnAJack,
					view: {
						camera: 'under-rear',
						near: 'jack-point-rear',
						highlight: ['jack-point-rear'],
						move: { part: 'jack-point-rear', way: 'up' }
					},
					source: ['om-eu#377', 'om-eu#378']
				},
				{
					id: 'stands-rear',
					do: 'Put a stand under each rear support point on the sills, and lower the car onto them.',
					view: {
						camera: 'under-rear',
						raised: 'rear',
						highlight: ['jack-point-rl', 'jack-point-rr']
					},
					source: ['rm-lifting']
				},
				{
					id: 'shake-rear',
					do: 'Push the car hard from the side.',
					expect: {
						good: 'It doesn’t move at all.',
						otherwise: 'Lift it again and set the stands anew.'
					},
					source: ['rm-lifting']
				},
				{
					id: 'wheels-off',
					do: 'Take both rear wheels off.',
					view: { camera: 'rear-left', raised: 'rear', highlight: ['wheel-rl', 'wheel-rr'] }
				}
			]
		},
		{
			title: 'One side at a time',
			steps: [
				{
					id: 'sides',
					each: [
						{ id: 'left', name: 'Left' },
						{ id: 'right', name: 'Right' }
					],
					steps: [
						{
							id: 'photo',
							do: 'Take a photo of how it all sits. The other side stays whole, so you can compare.'
						},
						{
							id: 'caliper-off',
							do: 'Hold the slide pins with the thin wrench, undo the caliper’s two bolts, and lift it off.',
							detail:
								'If the disc’s rusty edge holds the pads, press the piston back a little first. Look at the brake fluid tank before you do.',
							view: {
								...corner,
								near: 'brake-caliper-rear',
								highlight: ['brake-caliper-rear'],
								move: { part: 'brake-caliper-rear', way: 'out' }
							},
							source: ['rm-rear-brake-out']
						},
						{
							id: 'hang',
							do: 'Hang the caliper from the spring with a strap. It must never hang on its hose.'
						},
						{
							id: 'pads-out',
							do: 'Take the pads out, and then the metal clips they slide in. Mark each clip’s place: they’re all different.',
							view: {
								...corner,
								near: 'brake-pads-rear',
								off: ['wheel-rl', 'wheel-rr', 'brake-caliper-rear'],
								highlight: ['brake-pads-rear'],
								move: { part: 'brake-pads-rear', way: 'out' }
							},
							source: ['rm-rear-brake-out']
						},
						{
							id: 'judge',
							do: 'Measure the pads and the disc.',
							expect: {
								good: 'Pads well over 1 mm, disc at least 10.5 mm, and an even, shiny band.',
								otherwise: 'Replace them on both sides, never on one alone.'
							},
							detail:
								'If the disc has another number stamped on it, usually after “MIN TH”, go by that. The pads’ 1 mm is the American car’s limit, and this car has other pads. So don’t wait for the last millimeter.',
							source: ['brembo', 'rm-rear-brake-check']
						},
						{
							id: 'pins',
							do: 'Pull both slide pins out, wipe them and their holes clean, and grease them thinly. Put each back into its own hole.',
							expect: {
								good: 'Both slide in and out smoothly by hand.',
								otherwise: 'Clean off the rust. A pitted pin or a torn rubber boot needs replacing.'
							},
							view: {
								...corner,
								near: 'brake-slide-pins-rear',
								off: ['wheel-rl', 'wheel-rr', 'brake-caliper-rear', 'brake-pads-rear'],
								highlight: ['brake-slide-pins-rear'],
								move: { part: 'brake-slide-pins-rear', way: 'out' }
							},
							source: ['rm-rear-brake-out', 'rm-rear-brake-in']
						},
						{
							id: 'bracket-off',
							do: 'Only for a new disc: undo the bracket’s two bolts, and take it off.',
							view: {
								...corner,
								near: 'brake-bracket-rear',
								off: ['wheel-rl', 'wheel-rr', 'brake-caliper-rear', 'brake-pads-rear'],
								highlight: ['brake-bracket-rear'],
								move: { part: 'brake-bracket-rear', way: 'out' }
							},
							source: ['rm-rear-brake-out']
						},
						{
							id: 'disc-off',
							do: 'Only for a new disc: pull the old one off, and brush the hub until it’s clean and flat.',
							detail:
								'If it’s stuck, turn two M8 bolts into its threaded holes, a bit on each in turn. If the parking brake holds it, turn its adjuster back through the hole in the disc. Remember that you did: it has to be set again.',
							view: {
								...corner,
								near: 'brake-disc-rear',
								off: [
									'wheel-rl',
									'wheel-rr',
									'brake-caliper-rear',
									'brake-pads-rear',
									'brake-bracket-rear'
								],
								highlight: ['brake-disc-rear'],
								move: { part: 'brake-disc-rear', way: 'out' }
							},
							source: ['rm-rear-brake-out', 'this-car']
						},
						{
							id: 'disc-on',
							do: 'Only for a new disc: clean it with brake cleaner, and push it on.',
							view: {
								...corner,
								near: 'brake-disc-rear',
								off: [
									'wheel-rl',
									'wheel-rr',
									'brake-caliper-rear',
									'brake-pads-rear',
									'brake-bracket-rear'
								],
								highlight: ['brake-disc-rear'],
								move: { part: 'brake-disc-rear', way: 'in' }
							},
							source: ['rm-rear-brake-in']
						},
						{
							id: 'adjust-parking-brake',
							do: 'If you turned the adjuster, or the disc is new: hold the disc flat with two wheel nuts, and turn the adjuster until the disc locks. Then turn it back 8 notches.',
							detail:
								'The parking brake’s pedal stays released. Take the two nuts off again afterward. The 8 notches are the American car’s: the adjuster is the same, but the shoes have another part number. So go by how the disc turns.',
							expect: {
								good: 'The disc turns freely, without any rubbing from inside.',
								otherwise: 'Turn the adjuster back a bit more.'
							},
							view: {
								...corner,
								near: 'brake-disc-rear',
								off: [
									'wheel-rl',
									'wheel-rr',
									'brake-caliper-rear',
									'brake-pads-rear',
									'brake-bracket-rear'
								],
								highlight: ['brake-disc-rear']
							},
							source: ['rm-parking-brake']
						},
						{
							id: 'hole-plug',
							do: 'If the rubber plug of the adjuster’s hole was out, push it back in. A new disc needs it too.',
							detail: 'Without it, water gets to the parking brake.',
							source: ['rm-rear-brake-in', 'rm-parking-brake']
						},
						{
							id: 'bracket-on',
							do: 'If the bracket was off, bolt it back on.',
							torque: {
								nm: 72,
								what: 'Bracket, 2 bolts. The American car’s number, likely right here'
							},
							detail:
								'The bolts are the same part on both cars. But the bracket changed in December 2018, and no document for the new one was found. The 57 Nm in many videos are for the regular Prius, which has other rear brakes.',
							view: {
								...corner,
								near: 'brake-bracket-rear',
								off: ['wheel-rl', 'wheel-rr', 'brake-caliper-rear', 'brake-pads-rear'],
								highlight: ['brake-bracket-rear'],
								move: { part: 'brake-bracket-rear', way: 'tighten' }
							},
							source: ['rm-rear-brake-in']
						},
						{
							id: 'clips',
							do: 'Brush the pads’ seats clean, and press each clip into its own place.',
							detail:
								'The clips go in first, and then the pads. A clip that rides on a pad sits crooked.',
							source: ['rm-rear-brake-in', 'rm-rear-brake-check']
						},
						{
							id: 'tank-look',
							do: 'Go and look at the brake fluid tank. If it’s near MAX, take some out.',
							detail: 'You can’t see it from the wheel, and it runs over quietly.',
							view: tank,
							source: ['rm-brake-bleeding']
						},
						{
							id: 'piston-back',
							do: 'Push the piston straight back into the caliper, slowly and in two goes. Look at the tank in between.',
							detail: 'If it doesn’t move with steady force, stop. Don’t twist or hammer it.',
							view: {
								...corner,
								near: 'brake-caliper-rear',
								highlight: ['brake-caliper-rear'],
								move: { part: 'brake-caliper-rear', way: 'in' }
							},
							source: ['this-car']
						},
						{
							id: 'pads-in',
							do: 'Grease the backs of the pads thinly where the metal shims sit, and slide the pads in.',
							expect: {
								good: 'They slide by hand, and their faces are clean.',
								otherwise: 'Take them out. Look for a crooked clip or too much grease.'
							},
							view: {
								...corner,
								near: 'brake-pads-rear',
								off: ['wheel-rl', 'wheel-rr', 'brake-caliper-rear'],
								highlight: ['brake-pads-rear'],
								move: { part: 'brake-pads-rear', way: 'in' }
							},
							source: ['rm-rear-brake-in']
						},
						{
							id: 'caliper-on',
							do: 'Put the caliper over the pads, hold the pins, and tighten its two bolts.',
							torque: {
								nm: 27,
								what: 'Caliper, 2 bolts. The American car’s number, not confirmed for this one'
							},
							detail:
								'Cars built from December 2018 on have another caliper with other pins. Ask a Toyota workshop for its number. The 34 Nm in many videos are for the regular Prius, which has other rear brakes.',
							view: {
								...corner,
								near: 'brake-caliper-rear',
								highlight: ['brake-caliper-rear'],
								move: { part: 'brake-caliper-rear', way: 'tighten' }
							},
							source: ['rm-rear-brake-in']
						},
						{
							id: 'spin',
							do: 'Check that the hose isn’t twisted, and turn the disc by hand.',
							expect: {
								good: 'It turns, with a light and even rub.',
								otherwise: 'It’s stuck: look at the clips and the parking brake’s adjuster.'
							}
						}
					]
				}
			]
		},
		{
			title: 'Put it back',
			steps: [
				{
					id: 'wheels-on',
					do: 'Put the wheels on, and turn all nuts in by hand until they touch.',
					detail: nutSeat,
					view: { camera: 'rear-left', raised: 'rear', highlight: ['wheel-rl', 'wheel-rr'] },
					source: ['om-eu#412', 'om-eu#485']
				},
				{
					id: 'lift-rear',
					do: 'Check that nobody is under the car. Lift the rear a little in the middle, until both stands are free.',
					view: {
						camera: 'under-rear',
						near: 'jack-point-rear',
						raised: 'rear',
						highlight: ['jack-point-rear'],
						move: { part: 'jack-point-rear', way: 'up' }
					},
					source: ['om-eu#377', 'om-eu#479']
				},
				{
					id: 'stands-out',
					do: 'Pull both stands out, from the side.',
					warn: neverOnAJack,
					view: {
						camera: 'rear-left',
						raised: 'rear',
						highlight: ['jack-point-rl', 'jack-point-rr']
					}
				},
				{
					id: 'lower-rear',
					do: 'Lower the car slowly to the ground, and take the jack away.',
					view: {
						camera: 'under-rear',
						near: 'jack-point-rear',
						highlight: ['jack-point-rear'],
						move: { part: 'jack-point-rear', way: 'down' }
					}
				},
				{
					id: 'nuts-tight',
					do: 'Tighten the wheel nuts crosswise.',
					torque: { nm: 103, what: 'Wheel nuts' },
					view: {
						camera: 'rear-left',
						near: 'wheel-rl',
						highlight: ['wheel-nuts'],
						move: { part: 'wheel-nuts', way: 'tighten' }
					},
					source: ['om-eu#486', 'om-eu#533']
				},
				{
					id: 'fill-tank',
					do: 'Before the battery goes back on: fill the brake fluid tank up with fresh fluid, close to MAX.',
					detail:
						'As soon as the car has power, its pump draws fluid out of the tank. Don’t pour back what you took out.',
					expect: {
						good: 'Between MIN and MAX, close to MAX.',
						otherwise: 'Fill it up, or take some out.'
					},
					warn: {
						level: 'danger',
						text: 'The tank must never run empty. Air in the brakes makes them fail, and only Toyota’s tester gets it out.',
						source: ['rm-brake-bleeding']
					},
					view: tank,
					source: ['rm-brake-bleeding', 'om-eu#532']
				},
				{
					id: 'plugs-back',
					do: 'Put the clamp back on the battery, and plug the connector back into the brake fluid tank.',
					view: {
						camera: 'bay',
						near: 'brake-fluid-tank',
						open: ['hood'],
						ghost: ['cowl-cover'],
						highlight: ['brake-fluid-tank']
					},
					source: ['rm-rear-brake-in']
				},
				boxesBack,
				{
					id: 'first-power',
					do: 'Outdoors, with the chocks still in place: turn the car on in P, wait until the pump goes quiet, and turn it off again.',
					detail: 'Don’t press the pedal more than it takes to turn the car on.',
					view: { camera: 'front-left', highlight: ['wheel-fl', 'wheel-fr'] },
					warn: outdoors
				},
				{
					id: 'fluid-again',
					do: 'With the car off, look at the brake fluid tank right away, and top it up.',
					expect: {
						good: 'Between MIN and MAX.',
						otherwise:
							'Under MIN: fill it up before the car goes on again. Empty: don’t drive. Air got in, and a shop has to bleed the brakes with Toyota’s tester.'
					},
					view: tank,
					source: ['rm-brake-bleeding']
				},
				{
					id: 'pump-up',
					do: 'Outdoors, with the chocks still in place: turn the car on, stay in P, and press the brake pedal until it’s firm.',
					expect: {
						good: 'The pedal is high and firm, and it stays there.',
						otherwise: 'Don’t drive. Something isn’t right.'
					},
					warn: {
						level: 'danger',
						text: 'The first presses go nearly to the floor, and the car doesn’t brake yet.'
					},
					view: { camera: 'cabin', near: 'brake-pedal', highlight: ['brake-pedal'] }
				},
				{
					id: 'fluid',
					do: 'Turn the car off, and check the brake fluid’s level one last time.',
					guide: 'brake-fluid-level',
					expect: {
						good: 'Between MIN and MAX.',
						otherwise:
							'Top it up with fresh fluid, or take some out. Then put the cap and the small cover back.'
					},
					source: ['rm-brake-bleeding', 'om-eu#532']
				},
				{
					id: 'parking-brake',
					do: 'Press the parking brake’s pedal, and count the clicks.',
					expect: {
						good: '8 to 11 clicks.',
						otherwise:
							'The shoes or the cable need adjusting. If the shoes are right, let a shop set the cable.'
					},
					view: {
						camera: 'cabin',
						near: 'parking-brake-pedal',
						highlight: ['parking-brake-pedal']
					},
					source: ['rm-parking-brake', 'om-eu#532']
				},
				closeHood,
				{
					id: 'chocks-away',
					do: 'Leave the parking brake set, and take the chocks away.',
					view: { camera: 'front-left', highlight: ['wheel-fl', 'wheel-fr'] }
				}
			]
		},
		{
			title: 'Try it',
			steps: [
				{
					id: 'slow-test',
					do: 'Alone and slowly on an empty place, brake a few times.',
					expect: {
						good: 'It brakes straight and quietly, and no warning lights up.',
						otherwise:
							'Turn back and look. A stored code C1214 after such a job is no fault, and can be cleared.'
					},
					source: ['rm-rear-brake-out']
				},
				{
					id: 'hot-wheel',
					do: 'After the first real drive, hold a hand near both rear wheels.',
					expect: {
						good: 'Both are about equally warm.',
						otherwise: 'One is much hotter: that brake drags. Take it apart again.'
					}
				},
				{
					id: 'retighten',
					do: 'Check the wheel nuts with the torque wrench once more.',
					torque: { nm: 103, what: 'Wheel nuts' },
					source: ['om-eu#411', 'om-eu#533']
				}
			]
		}
	]
} satisfies Guide;
