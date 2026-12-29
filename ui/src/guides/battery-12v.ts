import { bootBattery, carOff, minusOff, minusOn, outdoors, reachBattery } from './shared';
import type { Guide } from './types';

export default {
	id: 'battery-12v',
	title: 'Check the 12 V battery',
	items: ['12V battery check'],
	kind: 'check',
	what: 'The small battery in the boot wakes the car up. When it’s weak, the car doesn’t start, however full the big one is.',
	minutes: [10, 15],
	level: 'light',
	warnings: [
		{
			level: 'care',
			text: 'Until READY is on, nothing charges the battery, and all of this drains it. So be quick, and switch the car off if something keeps you.',
			source: ['om-eu#228']
		},
		outdoors,
		{
			level: 'danger',
			text: 'The battery can give off explosive gas. No flames, no smoking, and no sparks from tools across its poles.',
			source: ['om-eu#391']
		},
		{
			level: 'danger',
			text: 'It holds acid. Wear safety glasses, and keep children away. Acid in the eyes: rinse for 15 minutes and see a doctor.',
			source: ['om-eu#391']
		}
	],
	parts: [
		{
			name: 'A new battery, if this one is worn out',
			spec: 'one made for this car. Gas from another kind can get into the cabin and explode',
			source: ['om-eu#392'],
			optional: true
		}
	],
	tools: [
		{ name: 'Multimeter', spec: 'for the more exact way', optional: true },
		{ name: 'Safety glasses', spec: 'for work at the battery itself', optional: true }
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					id: 'rest',
					do: 'Let the car stand for at least half an hour, best overnight.',
					detail: 'Right after a drive, the battery shows more than it has.',
					source: ['owners-12v']
				},
				{
					id: 'lights',
					do: 'With the car off, turn the high beam on for 30 seconds. Then turn it off.',
					detail: 'It takes away the charge that only sits on the surface.',
					view: { camera: 'front', highlight: ['lamps-front'] },
					source: ['rm-battery', 'om-eu#531']
				},
				{
					id: 'all-off',
					do: 'Turn off all lights, the seat heating, the fan, the rear window heating, and the radio.',
					detail: 'Anything that’s still on lowers the first two readings.',
					view: { camera: 'cabin', near: 'dashboard', highlight: ['dashboard'] },
					source: ['owners-12v']
				}
			]
		},
		{
			title: 'Read it on the car’s display',
			steps: [
				{
					id: 'power-once',
					do: 'Keep your foot off the brake, press the power button once, and wait for the screen to start.',
					view: { camera: 'cabin', near: 'dashboard', highlight: ['dashboard'] },
					source: ['owners-12v']
				},
				{
					id: 'open-menu',
					do: 'Hold the CAR button next to the screen. Meanwhile, turn the parking lights on and off three times.',
					detail:
						'Nothing happens? Turn them on and off four times. Or press the power button once more, wait for the map, and try again. If there’s no CAR button, hold AUDIO, or INFO on older cars.',
					view: { camera: 'cabin', near: 'dashboard', highlight: ['dashboard'] },
					source: ['this-car', 'rm-display', 'owners-12v']
				},
				{
					id: 'open-signals',
					do: 'Tap “Function Check/Setting”, then “Vehicle Signal”.',
					detail:
						'On older cars, it’s “Menu”, “Display Check”, and “Vehicle Signal Check”. Leave the rest of this menu alone: some of its buttons clear or change things.',
					source: ['rm-display', 'owners-12v']
				},
				{
					id: 'read-once',
					do: 'Read the number next to “Battery”, and write it down.',
					detail:
						'The display measures at the car’s electronics, while some of them run. So it shows a bit less than a meter on the battery’s poles.',
					expect: {
						good: '11.9 to 12.8 V, say Prius owners’ sites. Toyota gives no number for the display.',
						otherwise: 'A bit less proves nothing yet. The next readings tell more.'
					},
					source: ['owners-12v', 'rm-display']
				},
				{
					id: 'read-on',
					do: 'Press the power button again, with your foot still off the brake. Write the number down.',
					detail:
						'More of the car is on now. The seat heating works from here on, so check that its lights are dark.',
					expect: {
						good: 'About 12 V, say owners’ sites.',
						otherwise:
							'The cold can lower it. If it’s far below, skip the next reading, so the battery doesn’t run flat.'
					},
					source: ['owners-12v', 'om-eu#341']
				},
				{
					id: 'read-load',
					do: 'Turn on the headlights, the rear window heating, and the fan at full. Write the number down, then turn them off.',
					detail:
						'This says the most: a tired battery drops a lot under load. Cold makes any battery drop more. In one battery maker’s test, with a far heavier load, a good one may drop half a volt lower at freezing than at 21 °C.',
					expect: {
						good: '11.3 V or more is like a new battery, say owners’ sites.',
						otherwise:
							'10.2 V or less: it’s probably worn out, they say. In between, it’s aging, cold, or not full.'
					},
					view: { camera: 'front', highlight: ['lamps-front'] },
					source: ['owners-12v', 'agm-manual']
				},
				{
					id: 'read-ready',
					do: 'Press the brake and the power button. Once READY is lit, read the number again.',
					detail:
						'That’s the car charging the battery. A cold one needs more: about half a volt at freezing compared with 25 °C, says a battery maker. So expect higher numbers in winter.',
					expect: {
						good: '13.6 to 14.4 V, say owners’ sites, and up to about 14.9 V in the cold.',
						otherwise: 'If it stays lower for some minutes, have the charging checked.'
					},
					view: { camera: 'cabin', near: 'dashboard', highlight: ['dashboard'] },
					source: ['owners-12v', 'agm-manual']
				},
				{
					id: 'menu-off',
					do: 'Switch the car off. That also closes the menu.',
					detail:
						'Keep the four numbers, with the temperature outside. How far it drops under load, and how that changes from year to year, tells more than one number at rest.',
					source: ['owners-12v']
				}
			]
		},
		{
			title: 'If the numbers were low',
			steps: [
				{
					id: 'drive',
					do: 'Take a longer drive, let the car rest, and do the readings again.',
					detail:
						'The car charges the battery whenever READY is on. A charger does it more thoroughly: the steps are below.',
					expect: {
						good: 'The numbers are up again: it was only empty, for example from many short trips.',
						otherwise: 'Still low: charge it with a charger, or measure at its poles to be sure.'
					},
					source: ['om-eu#515']
				}
			]
		},
		{
			title: 'More exact, if they stay low: a multimeter',
			steps: [
				{
					id: 'rest-again',
					do: 'Let the car stand for a while again, best overnight.'
				},
				carOff,
				reachBattery,
				{
					id: 'look',
					do: 'Look at the poles, the clamps, and the case.',
					expect: {
						good: 'Clean poles, tight clamps, and no cracks.',
						otherwise:
							'Clean off corrosion and tighten loose clamps. Replace a battery that’s cracked or leaks.'
					},
					view: { ...bootBattery, highlight: ['battery-12v', 'battery-12v-minus'] },
					source: ['om-eu#389', 'rm-battery']
				},
				{
					id: 'surface',
					do: 'With the car off, turn the high beam on for 30 seconds. Then turn it off.',
					detail: 'It takes away the charge that only sits on the surface.',
					view: { camera: 'front', highlight: ['lamps-front'] },
					source: ['rm-battery', 'om-eu#531']
				},
				{
					id: 'measure',
					do: 'Hold the meter’s red tip on plus and the black one on minus, and read the voltage.',
					expect: {
						good: '12.0 V or more, at around 20 °C.',
						otherwise: 'Below 12.0 V: charge it, and measure again.'
					},
					view: { ...bootBattery, highlight: ['battery-12v'] },
					source: ['om-eu#531']
				},
				{
					...minusOff,
					do: 'If it needs charging: loosen the clamp on the minus pole, lift it off, and tuck it away.',
					source: ['this-car', 'om-eu#390', 'om-eu#392']
				},
				{
					id: 'charge',
					do: 'If it needs charging: charge it slowly, in the open air.',
					detail: '4.2 A at most. Switch the charger off before you connect or disconnect it.',
					warn: {
						level: 'danger',
						text: 'Faster charging can make the battery explode. Never charge it in a closed garage or while the car is on.',
						source: ['om-eu#391', 'om-eu#392']
					},
					source: ['om-eu#390', 'om-eu#391', 'om-eu#531']
				},
				{
					...minusOn,
					do: 'If the clamp was off: with the charger gone, put it back on the minus pole and tighten it.',
					warn: {
						level: 'danger',
						text: 'Don’t bridge plus and minus, or plus and the body, with the wrench. The spark can light the battery’s gas.',
						source: ['om-eu#391']
					}
				},
				{
					id: 'measure-again',
					do: 'If you charged it: turn the high beam on for 30 seconds with the car off, turn it off, and measure again.',
					expect: { good: '12.0 V or more.', otherwise: 'It’s worn out. Replace it.' },
					view: { ...bootBattery, highlight: ['battery-12v'] },
					source: ['om-eu#531']
				},
				{
					id: 'close-up',
					do: 'Put the boxes and the floor boards back.',
					view: {
						camera: 'boot',
						open: ['tailgate'],
						highlight: ['boot-side-box-right'],
						move: { part: 'boot-side-box-right', way: 'in' }
					}
				}
			]
		}
	],
	lookUp: [
		'Toyota’s own limits for the numbers on the car’s display: none found, so the ones here come from Prius owners’ sites, for an older Prius. At the battery’s poles, Toyota’s limit counts.'
	]
} satisfies Guide;
