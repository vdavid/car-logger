import { outdoors, startsByItself } from './shared';
import type { Guide } from './types';

export default {
	id: 'bulbs',
	title: 'Check all lights',
	items: ['bulb check'],
	kind: 'check',
	what: 'The car doesn’t tell about most lights that fail, so walk around it once in a while.',
	minutes: [5, 10],
	level: 'light',
	warnings: [
		outdoors,
		{
			level: 'care',
			text: 'Bulbs get very hot. Change one only with the car and the lights off, and once it’s cool. Don’t touch the glass with bare fingers.',
			source: ['om-eu#431']
		}
	],
	parts: [
		{
			name: 'Front fog light bulb',
			spec: 'H16, 19 W',
			source: ['om-eu#534'],
			optional: true
		},
		{
			name: 'Turn signal bulbs, front and rear',
			spec: '21 W, amber, wedge base',
			source: ['om-eu#534'],
			optional: true
		},
		{
			name: 'Reversing and rear fog bulb',
			spec: '21 W, clear, wedge base',
			source: ['om-eu#534'],
			optional: true
		},
		{
			name: 'License plate bulbs',
			spec: '5 W, clear, wedge base',
			source: ['om-eu#534'],
			optional: true
		}
	],
	tools: [
		{ name: 'A helper, or a wall that shows the light' },
		{ name: 'Flat screwdriver with a rag around its tip', optional: true }
	],
	sections: [
		{
			title: 'In front',
			steps: [
				{
					id: 'park',
					do: 'Without a helper: park with the rear close to a wall, in the dark if you can.',
					detail: 'Then you see the brake lights on it from your seat.',
					view: { camera: 'rear' },
					warn: outdoors
				},
				{
					id: 'on',
					do: 'Set the parking brake, and press POWER twice without the brake pedal.',
					detail: 'The lights work then, and the engine stays off.'
				},
				{
					id: 'front',
					do: 'Go through the position lights, the low beam, the high beam, and the front fog lights.',
					expect: {
						good: 'Both sides are lit, and equally bright.',
						otherwise: 'An LED light gets replaced as a whole by a shop.'
					},
					view: { camera: 'front', highlight: ['lamps-front'] },
					source: ['om-eu#423', 'om-eu#430']
				},
				{
					id: 'turn',
					do: 'Turn the hazard lights on, and walk around the car.',
					expect: {
						good: 'Front, mirrors, and rear all blink in step.',
						otherwise: 'Blinking faster than usual means that one is out.'
					},
					view: { camera: 'front-left', highlight: ['lamps-front', 'lamps-rear'] },
					source: ['om-eu#423', 'om-eu#424']
				}
			]
		},
		{
			title: 'At the rear',
			steps: [
				{
					id: 'tail',
					do: 'Check the tail lights and both lamps over the license plate.',
					expect: {
						good: 'All are lit.',
						otherwise: 'Note which one is out. It gets changed later, with everything off.'
					},
					view: { camera: 'rear', highlight: ['lamps-rear', 'lamps-plate'] },
					source: ['om-eu#424', 'om-eu#430']
				},
				{
					id: 'brake',
					do: 'Let someone press the brake. Or press it yourself, and look at the wall behind in the mirror.',
					expect: {
						good: 'Left, right, and the high one in the middle are lit.',
						otherwise: 'They’re LEDs: a shop replaces the whole light.'
					},
					view: { camera: 'rear', highlight: ['lamps-rear'] },
					source: ['om-eu#430']
				},
				{
					id: 'fog',
					do: 'Turn the rear fog light on.',
					expect: {
						good: 'One red light, in the left lamp.',
						otherwise: 'Note it. It gets changed later, with everything off.'
					},
					view: { camera: 'rear', highlight: ['lamps-rear'] },
					source: ['om-eu#424']
				},
				{
					id: 'reverse',
					do: 'Turn the car on to READY. Hold the brake down hard, shift to R, and let your helper look from the side, or look at the wall in the mirror. Then press P.',
					expect: {
						good: 'One white light, in the right lamp.',
						otherwise: 'Note it. It gets changed later, with everything off.'
					},
					warn: {
						level: 'danger',
						text: 'Nobody stands behind or in front of the car while it’s in R, and your foot stays on the brake.'
					},
					view: { camera: 'rear-right', highlight: ['lamps-rear'] },
					source: ['om-eu#424']
				},
				{ id: 'off', do: 'In P, turn the lights and the car off, and take the key away.' }
			]
		},
		{
			title: 'Change a bulb that’s out',
			steps: [
				{
					id: 'cool',
					do: 'With the car and the lights off, wait until the lamp is cool.',
					source: ['om-eu#431']
				},
				{
					id: 'rear-bulb',
					do: 'Turn signal, fog, or reversing light at the rear: open the tailgate, and pry off the cover beside the lamp. Turn the socket to the left, and change the bulb.',
					detail:
						'The upper socket is the turn signal. The lower one is the fog light on the left, and the reversing light on the right.',
					view: { camera: 'rear-left', open: ['tailgate'], highlight: ['lamps-rear'] },
					source: ['om-eu#424', 'om-eu#428']
				},
				{
					id: 'plate-bulb',
					do: 'License plate: open the tailgate, pry off its cover, turn the socket to the left, and change the bulb.',
					view: { camera: 'rear', open: ['tailgate'], highlight: ['lamps-plate'] },
					source: ['om-eu#429']
				},
				{
					id: 'front-bulb',
					do: 'Front turn signal: open the hood, turn the socket to the left, and change the bulb. A front fog light is behind the wheel arch’s liner.',
					warn: startsByItself,
					view: { camera: 'front-left', open: ['hood'], highlight: ['lamps-front'] },
					source: ['om-eu#425', 'om-eu#427']
				},
				{ id: 'recheck', do: 'Close everything, and check the new bulb.' }
			]
		}
	]
} satisfies Guide;
