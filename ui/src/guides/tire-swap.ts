import {
	chocks,
	levelGround,
	neverOnAJack,
	nutSeat,
	resetTireWarning,
	torqueWrench
} from './shared';
import type { Guide, View } from './types';

const wheel: View = { camera: 'left', near: 'wheel-fl', highlight: ['wheel-fl', 'wheel-nuts'] };
const bare: View = {
	camera: 'left',
	near: 'wheel-hub',
	off: ['wheel-fl'],
	highlight: ['wheel-hub']
};

export default {
	id: 'tire-swap',
	title: 'Swap summer and winter wheels',
	items: ['switch to summer tires', 'switch to winter tires'],
	kind: 'job',
	what: 'All four wheels change place with the other season’s set, one corner at a time.',
	minutes: [60, 90],
	level: 'medium',
	every: {
		text: 'In Sweden, winter tires are a must from December 1 to March 31 when the roads are wintry.',
		source: ['se-winter-tires']
	},
	warnings: [
		neverOnAJack,
		{
			level: 'danger',
			text: 'Loose nuts let a wheel fall off. Tighten all of them with a torque wrench, and again after the first drives.',
			source: ['om-eu#484', 'om-eu#411']
		},
		{
			level: 'care',
			text: 'No oil or grease on the bolts and nuts. They’d get too tight, or come loose.',
			source: ['om-eu#412']
		}
	],
	parts: [{ name: 'The other set of wheels, with their nuts' }],
	tools: [
		{ name: 'The car’s own jack', spec: 'from the boot, under the floor', source: ['om-eu#480'] },
		chocks,
		{ name: 'Deep socket for the nuts', spec: '21 mm', source: ['this-car'] },
		{ name: 'Long bar to loosen them' },
		torqueWrench('for 103 Nm'),
		{ name: 'Wire brush' },
		{ name: 'Chalk or tape, to mark the wheels' },
		{ name: 'Pump and gauge' }
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					id: 'plan',
					do: 'Decide which wheel goes where, before you start.',
					detail:
						'The two with the most tread go to the rear. Tires with an arrow stay on their side of the car, and the arrow points the way they roll.',
					source: ['se-winter-tires']
				},
				{
					id: 'other-set',
					do: 'Look over the other set.',
					expect: {
						good: 'Enough tread, no damage, and not too old.',
						otherwise: 'Get new tires before you swap.'
					},
					guide: 'tire-wear'
				},
				levelGround,
				{
					id: 'people-out',
					do: 'Turn the car off, and let everyone get out. It stays off until the car is on the ground.',
					source: ['om-eu#477', 'om-eu#479']
				}
			]
		},
		{
			title: 'One corner at a time',
			steps: [
				{
					id: 'corners',
					each: [
						{ id: 'fl', name: 'Front left' },
						{ id: 'fr', name: 'Front right' },
						{ id: 'rr', name: 'Rear right' },
						{ id: 'rl', name: 'Rear left' }
					],
					steps: [
						{
							id: 'chock',
							do: 'Chock the wheel on the opposite corner.',
							detail:
								'For a front wheel: behind the rear wheel on the other side. For a rear wheel: in front of the front wheel on the other side.',
							view: { camera: 'rear-right', highlight: ['wheel-rr'] },
							source: ['om-eu#482']
						},
						{
							id: 'loosen',
							do: 'Take the wheel’s cover off, and loosen each nut by one turn, with the wheel on the ground.',
							view: { ...wheel, move: { part: 'wheel-nuts', way: 'loosen' } },
							source: ['om-eu#482', 'om-eu#483']
						},
						{
							id: 'lift',
							do: 'Put the car’s own jack at the marked point on the sill, and lift until the wheel is barely off the ground.',
							detail:
								'It fits that spot. A floor jack doesn’t: it belongs at the middle points under the front and the rear, with stands under both sills. No hand or foot goes under the car.',
							warn: neverOnAJack,
							view: {
								camera: 'left',
								near: 'jack-point-fl',
								highlight: ['jack-point-fl'],
								move: { part: 'jack-point-fl', way: 'up' }
							},
							source: ['om-eu#377', 'om-eu#479', 'om-eu#483']
						},
						{
							id: 'wheel-off',
							do: 'Take the nuts off, and pull the wheel straight out. Mark it with where it was.',
							detail:
								'If it’s stuck, put all nuts back on loosely, lower the car, and let its weight break the wheel free. Don’t hit or kick a wheel while the car is on the jack.',
							view: { ...wheel, move: { part: 'wheel-fl', way: 'out' } },
							source: ['om-eu#483']
						},
						{
							id: 'clean',
							do: 'Brush rust and dirt off the hub and the back of the new wheel, where they touch.',
							detail:
								'Dirt in between lets the nuts come loose. It’s also a good moment for a look at the brakes.',
							guide: 'brake-check',
							view: bare,
							source: ['om-eu#485']
						},
						{
							id: 'wheel-on',
							do: 'Put the wheel on, and turn all nuts in by hand until they touch.',
							detail: nutSeat,
							view: { ...wheel, move: { part: 'wheel-fl', way: 'in' } },
							source: ['om-eu#412', 'om-eu#485']
						},
						{
							id: 'lower',
							do: 'Check that nobody is close. Lower the car until the wheel stands on the ground.',
							view: {
								camera: 'left',
								near: 'jack-point-fl',
								highlight: ['jack-point-fl'],
								move: { part: 'jack-point-fl', way: 'down' }
							},
							source: ['om-eu#486']
						},
						{
							id: 'tighten',
							do: 'Tighten the nuts crosswise, in two or three rounds.',
							torque: { nm: 103, what: 'Wheel nuts' },
							detail:
								'An impact wrench may bring them close. The last bit is for the torque wrench.',
							view: { ...wheel, move: { part: 'wheel-nuts', way: 'tighten' } },
							source: ['om-eu#486']
						}
					]
				}
			]
		},
		{
			title: 'Finish',
			steps: [
				{
					id: 'chock-away',
					do: 'Take the chock away, and put the jack back in its place in the boot.',
					source: ['om-eu#489']
				},
				{
					id: 'pressure',
					do: 'When the tires are cold, set the pressure of all four.',
					detail: 'They lose air over months in storage.',
					guide: 'tire-pressure'
				},
				resetTireWarning,
				{
					id: 'covers',
					do: 'Put the wheel covers on, with the cutout at the valve.',
					source: ['om-eu#486']
				},
				{
					id: 'note',
					do: 'Note which wheel is where now, for the next swap.'
				},
				{
					id: 'retighten',
					do: 'After the first drives, check every nut with the torque wrench again.',
					detail: 'Toyota wants one more check by 1,600 km.',
					torque: { nm: 103, what: 'Wheel nuts' },
					view: wheel,
					source: ['om-eu#411', 'om-eu#533']
				},
				{
					id: 'store',
					do: 'Wash the other set, and store it cool, dry, and dark.',
					source: ['se-winter-tires', 'om-eu#365']
				}
			]
		}
	],
	lookUp: [
		'Whether the wheels that aren’t Toyota’s need nuts of their own: look at the seat’s shape in the rim, or ask who sold them.'
	]
} satisfies Guide;
