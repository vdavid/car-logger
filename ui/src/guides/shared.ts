/** Steps and warnings that several guides have in common. */

import type { Step, Thing, View, Warning } from './types';

export const orangeCables: Warning = {
	level: 'danger',
	text: 'Orange cables carry high voltage and can kill. Don’t touch, unplug, or lean on them, and keep tools away.',
	source: ['om-eu#88']
};
export const startsByItself: Warning = {
	level: 'danger',
	text: 'While READY is lit, the engine can start at any moment, also when it’s silent. Turn the car off before your hands go in.',
	source: ['rm-inverter-coolant']
};
export const outdoors: Warning = {
	level: 'danger',
	text: 'Run the car only outdoors: exhaust gas has no smell of its own and kills, also in a garage with an open door. READY can start the engine at any moment.',
	source: ['om-eu#80']
};
export const neverOnAJack: Warning = {
	level: 'danger',
	text: 'Never get under a car that only a jack holds up. It has to stand on stands.',
	source: ['om-eu#479', 'rm-lifting']
};
export const hotCoolant: Warning = {
	level: 'danger',
	text: 'Never open a coolant cap while the system is hot. It’s under pressure and sprays.',
	source: ['om-eu#386']
};
export const coolantIsPoison: Warning = {
	level: 'danger',
	text: 'Coolant is poisonous. Keep children and animals away, and wipe up every drop.'
};
export const oilOnSkin: Warning = {
	level: 'care',
	text: 'Used oil is bad for your skin. Wear gloves, and wash it off with soap.',
	source: ['om-eu#384', 'rm-oil']
};

export const jack: Thing = { name: 'Floor jack' };
export const stands = (count: string): Thing => ({ name: 'Car stands', spec: count });
export const chocks: Thing = { name: 'Wheel chocks' };
export const torqueWrench = (range: string): Thing => ({ name: 'Torque wrench', spec: range });
export const gloves: Thing = { name: 'Gloves' };
export const rags: Thing = { name: 'Rags' };

/** How a wheel nut sits, for the step that puts a wheel on. */
export const nutSeat =
	'Aluminum wheel, Toyota’s nuts: turn until the nut’s flat washer touches the wheel. Steel wheel: the nut’s cone goes toward the wheel, until it touches its seat.';

export const carOff: Step = {
	id: 'car-off',
	do: 'Turn the car fully off, and take the key well away from it.',
	detail: 'READY and the rest of the dashboard are dark. Then nothing can start the engine.',
	warn: startsByItself
};
export const openHood: Step = {
	id: 'open-hood',
	do: 'Open the hood and prop it up with its rod.',
	view: {
		camera: 'front-left',
		open: ['hood'],
		highlight: ['hood'],
		move: { part: 'hood', way: 'up' }
	}
};
export const closeHood: Step = {
	id: 'close-hood',
	do: 'Put the rod back in its clip, close the hood, and check that it’s locked.',
	view: { camera: 'front-left', highlight: ['hood'], move: { part: 'hood', way: 'down' } }
};
export const levelGround: Step = {
	id: 'level-ground',
	do: 'Park on hard, level ground. Press P and set the parking brake.',
	source: ['om-eu#477']
};

/** Front wheels off the ground, on two stands. */
export const raiseFront: Step[] = [
	{
		id: 'chock-rear',
		do: 'Chock both rear wheels, in front and behind.',
		view: { camera: 'rear-left', highlight: ['wheel-rl', 'wheel-rr'] },
		source: ['rm-lifting']
	},
	{
		id: 'jack-front',
		do: 'Lift the front with the floor jack, at the front jack point in the middle.',
		detail:
			'Nobody sits in the car, and nothing lies on or under the jack. The small jack from the boot isn’t for this.',
		warn: neverOnAJack,
		view: {
			camera: 'under-front',
			near: 'jack-point-front',
			highlight: ['jack-point-front'],
			move: { part: 'jack-point-front', way: 'up' }
		},
		source: ['om-eu#377', 'om-eu#479']
	},
	{
		id: 'stands-front',
		do: 'Put a stand under each front support point on the sills, and lower the car onto them.',
		detail:
			'The marks on the sills show the points. Leave the jack in place as a spare, barely touching.',
		view: {
			camera: 'under-front',
			raised: 'front',
			highlight: ['jack-point-fl', 'jack-point-fr']
		},
		source: ['rm-lifting']
	},
	{
		id: 'shake-front',
		do: 'Push the car hard from the side before you go under it.',
		expect: {
			good: 'It doesn’t move at all.',
			otherwise: 'Lift it again and set the stands anew.'
		},
		source: ['rm-lifting']
	}
];
export const lowerFront: Step[] = [
	{
		id: 'clear-front',
		do: 'Check that nobody and nothing is under the car, and that the rear wheels are still chocked.',
		view: { camera: 'left', raised: 'front', highlight: ['wheel-rl'] },
		source: ['rm-lifting', 'om-eu#479']
	},
	{
		id: 'lift-front',
		do: 'Lift the front a little at the middle jack point, until both stands are free.',
		view: {
			camera: 'under-front',
			near: 'jack-point-front',
			raised: 'front',
			highlight: ['jack-point-front'],
			move: { part: 'jack-point-front', way: 'up' }
		},
		source: ['om-eu#377']
	},
	{
		id: 'stands-out-front',
		do: 'Pull both front stands out, from the side. Don’t reach under the car.',
		warn: neverOnAJack,
		view: { camera: 'left', raised: 'front', highlight: ['jack-point-fl', 'jack-point-fr'] }
	},
	{
		id: 'lower-front',
		do: 'Lower the front slowly to the ground, and take the jack away.',
		view: {
			camera: 'under-front',
			near: 'jack-point-front',
			highlight: ['jack-point-front'],
			move: { part: 'jack-point-front', way: 'down' }
		}
	},
	{
		id: 'chocks-away',
		do: 'Take the chocks away.',
		view: { camera: 'left', highlight: ['wheel-rl', 'wheel-fl'] }
	}
];

/** Level and off the ground, for the transaxle: its oil level only counts on a level car. */
export const raiseAll: Step[] = [
	...raiseFront.slice(0, 3),
	{
		id: 'jack-rear',
		do: 'Lift the rear with the floor jack, at the rear jack point in the middle.',
		detail:
			'Never lift at the rear suspension. Watch the front stands on the way up: they have to stay upright.',
		warn: neverOnAJack,
		view: {
			camera: 'under-rear',
			near: 'jack-point-rear',
			raised: 'front',
			highlight: ['jack-point-rear'],
			move: { part: 'jack-point-rear', way: 'up' }
		},
		source: ['om-eu#377', 'om-eu#378', 'rm-lifting']
	},
	{
		id: 'stands-rear',
		do: 'Put a stand under each rear support point on the sills, and lower the car onto them.',
		view: { camera: 'under-rear', raised: 'all', highlight: ['jack-point-rl', 'jack-point-rr'] },
		source: ['rm-lifting']
	},
	{
		id: 'level-check',
		do: 'Lay a spirit level on both sills, along the car and across it.',
		expect: { good: 'The car is level both ways.', otherwise: 'Change the height of the stands.' },
		view: { camera: 'left', raised: 'all' },
		source: ['rm-transaxle-level']
	},
	{
		id: 'shake-all',
		do: 'Push the car hard from the side before you go under it.',
		expect: { good: 'It doesn’t move at all.', otherwise: 'Set the stands anew.' },
		source: ['rm-lifting']
	}
];
export const lowerAll: Step[] = [
	{
		id: 'clear-rear',
		do: 'Check that nobody and nothing is under the car.',
		view: { camera: 'left', raised: 'all' },
		source: ['om-eu#479']
	},
	{
		id: 'lift-rear',
		do: 'Rear first: lift it a little at the middle jack point, until both rear stands are free.',
		detail: 'Watch the front stands: they have to stay upright.',
		view: {
			camera: 'under-rear',
			near: 'jack-point-rear',
			raised: 'all',
			highlight: ['jack-point-rear'],
			move: { part: 'jack-point-rear', way: 'up' }
		},
		source: ['om-eu#377']
	},
	{
		id: 'stands-out-rear',
		do: 'Pull both rear stands out, from the side. Don’t reach under the car.',
		warn: neverOnAJack,
		view: { camera: 'left', raised: 'all', highlight: ['jack-point-rl', 'jack-point-rr'] }
	},
	{
		id: 'lower-rear',
		do: 'Lower the rear slowly to the ground.',
		view: {
			camera: 'under-rear',
			near: 'jack-point-rear',
			raised: 'front',
			highlight: ['jack-point-rear'],
			move: { part: 'jack-point-rear', way: 'down' }
		}
	},
	{
		id: 'chock-rear-again',
		do: 'Chock both rear wheels again, in front and behind. Only then go on with the front.',
		view: { camera: 'rear-left', raised: 'front', highlight: ['wheel-rl', 'wheel-rr'] },
		source: ['rm-lifting']
	},
	...lowerFront
];

export const underCoverOff = (raised: View['raised']): Step => ({
	id: 'under-cover-off',
	do: 'Take off the big cover under the engine. Keep its screws and clips together.',
	detail:
		'It’s held all around its edge, and it drops at one end first. Support it with a knee or a box.',
	view: {
		camera: 'under-front',
		raised,
		highlight: ['under-cover'],
		move: { part: 'under-cover', way: 'down' }
	},
	source: ['rm-under-cover']
});
export const underCoverOn = (raised: View['raised']): Step => ({
	id: 'under-cover-on',
	do: 'Put the cover under the engine back, with every screw and clip.',
	view: {
		camera: 'under-front',
		raised,
		highlight: ['under-cover'],
		move: { part: 'under-cover', way: 'up' }
	}
});

/** After a new pressure or a wheel swap. */
export const resetTireWarning: Step = {
	id: 'tire-warning',
	do: 'Tell the car the new pressure: press POWER twice without the brake, and hold the tire button until the tire light has blinked slowly 3 times.',
	detail:
		'The button is under the dashboard, by the driver’s knees. The car stands still. Then leave it on for a few minutes, and turn it off.',
	expect: {
		good: 'The light blinks 3 times, and stays off on the next drives.',
		otherwise:
			'It blinks for a minute and then stays on: the car doesn’t know the sensors in these wheels. It can remember two sets, so have a shop register both.'
	},
	warn: {
		level: 'danger',
		text: 'Only with all tires cold and at the right pressure. The car takes that as normal, so with a wrong one it warns too late.',
		source: ['om-eu#407']
	},
	view: { camera: 'cabin', highlight: ['dashboard'] },
	source: ['om-eu#395', 'om-eu#396', 'om-eu#398']
};

/** The 12 V battery sits in the boot, on the right. */
export const bootBattery: View = {
	camera: 'boot',
	near: 'battery-12v',
	open: ['tailgate', 'load-floor'],
	off: ['boot-side-box-right']
};
export const reachBattery: Step = {
	id: 'reach-battery',
	do: 'In the boot, take out the floor boards and the boxes in the middle and on the right.',
	detail: 'The 12 V battery is on the right side.',
	view: {
		camera: 'boot',
		open: ['tailgate', 'load-floor'],
		highlight: ['boot-side-box-right'],
		move: { part: 'boot-side-box-right', way: 'out' }
	},
	source: ['om-eu#389']
};
export const minusOff: Step = {
	id: 'minus-off',
	do: 'Loosen the clamp on the minus pole, lift it off, and tuck it away so that it can’t spring back.',
	detail:
		'Leave the tailgate open: without the battery its lock doesn’t work. The nut takes a 14 mm wrench.',
	warn: {
		level: 'danger',
		text: 'Undo the clamp at the battery, not the cable’s end at the body. It could touch the plus pole.',
		source: ['om-eu#392']
	},
	view: {
		...bootBattery,
		highlight: ['battery-12v-minus'],
		move: { part: 'battery-12v-minus', way: 'up' }
	},
	source: ['this-car', 'om-eu#392']
};
export const boxesBack: Step = {
	id: 'boxes-back',
	do: 'Put the boxes and the floor boards in the boot back.',
	view: {
		camera: 'boot',
		open: ['tailgate'],
		highlight: ['boot-side-box-right'],
		move: { part: 'boot-side-box-right', way: 'in' }
	}
};
export const minusOn: Step = {
	id: 'minus-on',
	do: 'Put the clamp back on the minus pole and tighten it snugly.',
	detail:
		'The first start may need a second try. The clock and the windows’ one-touch may have to be set again.',
	view: {
		...bootBattery,
		highlight: ['battery-12v-minus'],
		move: { part: 'battery-12v-minus', way: 'down' }
	},
	source: ['om-eu#390']
};
