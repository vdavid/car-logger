import { bootBattery, carOff, minusOff, minusOn, reachBattery } from './shared';
import type { Guide } from './types';

export default {
	id: 'battery-12v',
	title: 'Check the 12 V battery',
	items: ['12V battery check'],
	kind: 'check',
	what: 'The small battery in the boot wakes the car up. When it’s weak, the car doesn’t start, however full the big one is.',
	minutes: [15, 25],
	level: 'light',
	warnings: [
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
	tools: [{ name: 'Multimeter' }, { name: 'Safety glasses' }],
	sections: [
		{
			title: 'Get to it',
			steps: [
				{
					id: 'rest',
					do: 'Let the car stand for a while, best overnight.',
					detail: 'Right after a drive, the battery shows more than it has.'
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
				}
			]
		},
		{
			title: 'Measure',
			steps: [
				{
					id: 'lights',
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
		'The right voltage with READY on, while the car charges the battery: the repair manual only has it for a current clamp test. The app shows the live value, so compare with earlier days.'
	]
} satisfies Guide;
