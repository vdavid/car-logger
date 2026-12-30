import { carOff, chocks, jack, levelGround, neverOnAJack, nutSeat, stands } from './shared';
import type { Cite, Guide, Section, View } from './types';

/**
 * One end of the car at a time, since the floor jack lifts both wheels of it. The views are told from the front left
 * wheel, like in every round: the screen turns them to the right one.
 */
function end(where: 'front' | 'rear'): Section {
	const front = where === 'front';
	const other = front ? 'rear' : 'front';
	const wheels = front
		? [
				{ id: 'fl', name: 'Front left' },
				{ id: 'fr', name: 'Front right' }
			]
		: [
				{ id: 'rl', name: 'Rear left' },
				{ id: 'rr', name: 'Rear right' }
			];
	const both = front ? (['wheel-fl', 'wheel-fr'] as const) : (['wheel-rl', 'wheel-rr'] as const);
	const others = front ? (['wheel-rl', 'wheel-rr'] as const) : (['wheel-fl', 'wheel-fr'] as const);
	const middle = front ? 'jack-point-front' : 'jack-point-rear';
	const sills = front
		? (['jack-point-fl', 'jack-point-fr'] as const)
		: (['jack-point-rl', 'jack-point-rr'] as const);
	const below: View['camera'] = front ? 'under-front' : 'under-rear';
	const side: View['camera'] = front ? 'front-left' : 'rear-left';
	// The American car has other front discs, 25 mm thick, and its manual allows 22. That's too thin for these.
	const [pad, disc, least] = front ? ['12', '28', '25'] : ['10', '12', '10.5'];
	const checked: Cite[] = front
		? ['toyota-uk-2020', 'brembo', 'valeo-front-disc']
		: ['toyota-uk-2020', 'brembo', 'rm-rear-brake-check'];
	return {
		title: front ? 'The front brakes' : 'The rear brakes',
		steps: [
			{
				id: `${where}-chock`,
				do: `Chock both ${other} wheels, in front and behind.`,
				view: { camera: front ? 'rear-left' : 'front-left', highlight: [...others] },
				source: ['rm-lifting']
			},
			{
				id: `${where}-loosen`,
				do: `With the wheels on the ground, loosen the nuts of both ${where} wheels by one turn.`,
				view: { camera: side, highlight: [...both] },
				source: ['om-eu#482']
			},
			{
				id: `${where}-lift`,
				do: `Lift the ${where} with the floor jack, at the jack point in the middle.`,
				detail: front ? undefined : 'Never lift at the rear suspension.',
				warn: neverOnAJack,
				view: {
					camera: below,
					near: middle,
					highlight: [middle],
					move: { part: middle, way: 'up' }
				},
				source: ['om-eu#377', 'om-eu#378']
			},
			{
				id: `${where}-stands`,
				do: `Put a stand under each ${where} support point on the sills, and lower the car onto them.`,
				view: { camera: below, raised: where, highlight: [...sills] },
				source: ['rm-lifting']
			},
			{
				id: `${where}-shake`,
				do: 'Push the car hard from the side.',
				expect: {
					good: 'It doesn’t move at all.',
					otherwise: 'Lift it again and set the stands anew.'
				},
				source: ['rm-lifting']
			},
			{
				id: `${where}-wheels`,
				each: wheels,
				steps: [
					{
						id: 'wheel-off',
						do: 'Take the nuts off, and pull the wheel straight out.',
						view: {
							camera: 'left',
							near: 'wheel-fl',
							raised: where,
							highlight: ['wheel-fl'],
							move: { part: 'wheel-fl', way: 'out' }
						},
						source: ['om-eu#483']
					},
					{
						id: 'pads',
						do: 'Look at both pads from the edge and through the caliper’s window. Measure the lining, without its metal plate.',
						expect: {
							good: 'Well over 1 mm on both, and about the same.',
							otherwise:
								'Getting close to 1 mm: replace them. One much thinner than the other: the caliper’s pins are stuck.'
						},
						detail: `The 1 mm is the American car’s limit, and its new pads have ${pad} mm. This car’s pads are another part, and Toyota’s numbers for them weren’t found. So don’t wait for the last millimeter.`,
						guide: front ? undefined : 'rear-brakes',
						view: {
							camera: 'left',
							near: 'brake-pads-front',
							raised: where,
							off: ['wheel-fl'],
							ghost: ['brake-caliper-front'],
							highlight: ['brake-pads-front']
						},
						source: [front ? 'rm-front-brake-check' : 'rm-rear-brake-check']
					},
					{
						id: 'disc',
						do: 'Look at both faces of the disc, and measure how thick it is where the pads touch.',
						expect: {
							good: `A shiny band across, at least ${least} mm thick. Rust only at the edges.`,
							otherwise:
								'Thinner, cracked, or with a rough and pitted band: replace the discs and the pads on both sides.'
						},
						detail: `The disc itself has the last word: look for “MIN TH” and a number, usually stamped on its middle part or its edge. If that differs from ${least} mm, go by the stamp. The inner face is often the worse one. A new one has ${disc} mm.`,
						view: {
							camera: 'left',
							near: 'brake-disc-front',
							raised: where,
							off: ['wheel-fl'],
							highlight: ['brake-disc-front']
						},
						source: checked
					},
					{
						id: 'hose',
						do: 'Look at the brake hose and around the piston.',
						expect: {
							good: 'Dry, without cracks.',
							otherwise: 'Wet: that’s a leak. Don’t drive, and have it fixed.'
						},
						view: {
							camera: 'left',
							near: 'brake-caliper-front',
							raised: where,
							off: ['wheel-fl'],
							highlight: ['brake-caliper-front']
						}
					},
					{
						id: 'wheel-on',
						do: 'Put the wheel back on, and turn all nuts in by hand until they touch.',
						detail: nutSeat,
						view: {
							camera: 'left',
							near: 'wheel-fl',
							raised: where,
							highlight: ['wheel-fl'],
							move: { part: 'wheel-fl', way: 'in' }
						},
						source: ['om-eu#412', 'om-eu#485']
					}
				]
			},
			{
				id: `${where}-lift-again`,
				do: `Check that nobody is under the car. Lift the ${where} a little in the middle, until both stands are free.`,
				view: {
					camera: below,
					near: middle,
					raised: where,
					highlight: [middle],
					move: { part: middle, way: 'up' }
				},
				source: ['om-eu#377', 'om-eu#479']
			},
			{
				id: `${where}-stands-out`,
				do: 'Pull both stands out, from the side.',
				warn: neverOnAJack,
				view: { camera: side, raised: where, highlight: [...sills] }
			},
			{
				id: `${where}-lower`,
				do: 'Lower the car slowly to the ground.',
				view: {
					camera: below,
					near: middle,
					highlight: [middle],
					move: { part: middle, way: 'down' }
				}
			},
			{
				id: `${where}-tighten`,
				do: `Tighten the nuts of both ${where} wheels crosswise, in two or three rounds.`,
				torque: { nm: 103, what: 'Wheel nuts' },
				view: { camera: side, highlight: [...both] },
				source: ['om-eu#486']
			},
			{
				id: `${where}-chocks-away`,
				do: `Take the chocks away from the ${other} wheels.`,
				view: { camera: front ? 'rear-left' : 'front-left', highlight: [...others] }
			}
		]
	};
}

export default {
	id: 'brake-check',
	title: 'Check the brake pads and discs',
	items: ['brake pad + disc check', 'brake pad and disc check'],
	kind: 'check',
	what: 'A hybrid brakes mostly with its motor, so the brakes rust more than they wear, and the rear ones most of all.',
	minutes: [45, 90],
	level: 'medium',
	warnings: [
		neverOnAJack,
		{
			level: 'danger',
			text: 'After a drive, discs and wheels are hot enough to burn you. Let them cool.',
			source: ['om-eu#484']
		},
		{ level: 'care', text: 'Nobody presses the brake pedal while a wheel is off.' }
	],
	parts: [],
	tools: [
		jack,
		stands('2'),
		chocks,
		{ name: 'Deep socket for the wheel nuts', spec: '21 mm', source: ['this-car'] },
		{ name: 'Torque wrench', spec: 'for 103 Nm' },
		{ name: 'Lamp' },
		{ name: 'Ruler, or a caliper for the discs' }
	],
	sections: [
		{
			title: 'Get ready',
			steps: [
				{
					id: 'with-tires',
					do: 'A first look is quick at the wheel swap, when each wheel is off anyway. These steps are for a proper check.',
					guide: 'tire-swap'
				},
				levelGround,
				carOff
			]
		},
		end('front'),
		end('rear'),
		{
			title: 'Finish',
			steps: [
				{
					id: 'retighten',
					do: 'After the first drives, check every wheel nut with the torque wrench again.',
					detail: 'Toyota wants one more check by 1,600 km.',
					torque: { nm: 103, what: 'Wheel nuts' },
					source: ['om-eu#411', 'om-eu#533']
				}
			]
		}
	]
} satisfies Guide;
