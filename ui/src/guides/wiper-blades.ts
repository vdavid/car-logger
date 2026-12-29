import type { Guide } from './types';

export default {
	id: 'wiper-blades',
	title: 'Change the wiper blades',
	items: ['wiper blades'],
	kind: 'job',
	what: 'Streaks and squeaks mean that the rubber is worn or hard.',
	minutes: [5, 15],
	level: 'light',
	warnings: [
		{
			level: 'care',
			text: 'A bare wiper arm that snaps back can crack the windshield. Keep a towel under it.',
			source: ['rm-blades']
		},
		{
			level: 'danger',
			text: 'In AUTO, the wipers can start by themselves and catch your fingers. Switch them off first.',
			source: ['om-eu#364']
		}
	],
	parts: [
		{
			name: 'Two front blades',
			spec: 'the driver’s side has the longer one. Measure the old ones'
		},
		{ name: 'Rear blade', optional: true }
	],
	tools: [{ name: 'Towel' }],
	sections: [
		{
			title: 'Change them',
			steps: [
				{
					id: 'off',
					do: 'Switch the wipers off, and turn the car off.',
					source: ['om-eu#364']
				},
				{
					id: 'blades',
					each: [
						{ id: 'driver', name: 'Driver’s side' },
						{ id: 'passenger', name: 'Passenger’s side' }
					],
					steps: [
						{
							id: 'lift',
							do: 'Lift the arm off the glass, and lay the towel under it.',
							detail: 'If the hood is in the way, lift the driver’s arm first.',
							view: {
								camera: 'front',
								near: 'wiper-left',
								highlight: ['wiper-left'],
								move: { part: 'wiper-left', way: 'up' }
							}
						},
						{
							id: 'blade-off',
							do: 'Open the catch where the blade meets the arm, and slide the blade off its hook.',
							view: { camera: 'front', near: 'wiper-left', highlight: ['wiper-left'] },
							source: ['rm-blades']
						},
						{
							id: 'blade-on',
							do: 'Slide the new blade on until it clicks, and pull at it.',
							expect: {
								good: 'It holds.',
								otherwise: 'Take it off, and check that the adapter fits.'
							},
							view: { camera: 'front', near: 'wiper-left', highlight: ['wiper-left'] },
							source: ['rm-blades']
						},
						{
							id: 'lower',
							do: 'Take the towel away, and lower the arm gently.',
							view: {
								camera: 'front',
								near: 'wiper-left',
								highlight: ['wiper-left'],
								move: { part: 'wiper-left', way: 'down' }
							}
						}
					]
				},
				{
					id: 'try',
					do: 'Clean the windshield, and run the wipers with washer fluid.',
					expect: {
						good: 'They wipe clean, and touch nothing.',
						otherwise:
							'Streaks: wipe the rubber with a damp cloth. Still there: check that the blade sits right.'
					},
					view: { camera: 'front', highlight: ['wiper-left', 'wiper-right', 'windshield'] }
				}
			]
		}
	],
	lookUp: [
		'The blades’ exact lengths: shops’ lists for this car disagree, so measure the old ones.'
	]
} satisfies Guide;
