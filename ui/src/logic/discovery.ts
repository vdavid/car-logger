import type { Discovery, DiscoveryItem } from '../bridge';

/**
 * The checklist of Discovery mode, temporary: what to switch, open, and press in the parked car, so the phone can find the value behind it. Which requests
 * go with an item is private, and the phone's business (catalog/CLAUDE.md). The ids tie the two together.
 */
export interface Task {
	id: string;
	title: string;
	/** What to do, one tap each. The last one mostly undoes it. */
	steps: string[];
	/** At least this long per step, for what moves slowly. */
	seconds?: number;
	/** Said ahead of the first step. */
	hint?: string;
	/** Tried once, and not settled by what came of it. This is said in place of the tick's own words, which only know whether anything changed. */
	open?: string;
}

const onOff = (what: string): string[] => [`Switch ${what} on`, `Switch ${what} off`];
const openClose = (what: string): string[] => [`Open ${what}`, `Close ${what}`];
const belt = (who: string): string[] => [`Fasten ${who} belt`, `Unfasten ${who} belt`];
const window = (id: string, which: string): Task => ({
	id,
	title: `${which} window`,
	steps: [
		`Open the ${which.toLowerCase()} window halfway`,
		'Open it all the way',
		'Close it halfway',
		'Close it all the way'
	],
	seconds: 6
});
const held = 'Hold it until the phone buzzes.';

export const groups: { title: string; tasks: Task[] }[] = [
	{
		title: 'The front doors and the driver’s belt',
		tasks: [
			{ id: 'door-driver', title: 'Driver’s door', steps: openClose('the driver’s door') },
			{ id: 'belt-driver', title: 'Driver’s belt', steps: belt('the driver’s') },
			{
				id: 'door-passenger',
				title: 'Front passenger’s door',
				steps: openClose('the front passenger’s door')
			}
		]
	},
	{
		title: 'From the driver’s seat',
		tasks: [
			window('window-driver', 'Driver’s'),
			window('window-passenger', 'Front passenger’s'),
			window('window-rl', 'Rear left'),
			window('window-rr', 'Rear right'),
			{
				id: 'window-lock',
				title: 'Window lock button',
				open: 'Tried once. Only counters changed, which move by themselves.',
				steps: ['Press the window lock button', 'Press it again']
			},
			{ id: 'locks', title: 'Door locks', steps: ['Lock the doors', 'Unlock them'] },
			{
				id: 'mirrors',
				title: 'Side mirrors',
				open: 'Tried once. Only counters changed, which move by themselves.',
				steps: ['Fold the mirrors in', 'Fold them out']
			},
			{
				id: 'lights-position',
				title: 'Position lights',
				steps: onOff('the position lights')
			},
			{ id: 'lights-low', title: 'Low beam', steps: onOff('the low beam') },
			{
				id: 'lights-high',
				title: 'High beam',
				steps: onOff('the high beam'),
				hint: 'Switch the low beam on first, and look who’s in front of the car.'
			},
			{
				id: 'fog-front',
				title: 'Front fog lights',
				steps: onOff('the front fog lights'),
				hint: 'Switch the position lights on first.'
			},
			{
				id: 'fog-rear',
				title: 'Rear fog light',
				open: 'Tried once. It showed for a moment and was gone, so the light itself isn’t found.',
				steps: onOff('the rear fog light'),
				hint: 'Switch the low beam on first.'
			},
			{ id: 'turn-left', title: 'Left turn signal', steps: onOff('the left turn signal') },
			{ id: 'turn-right', title: 'Right turn signal', steps: onOff('the right turn signal') },
			{
				id: 'hazard',
				title: 'Hazard lights',
				steps: onOff('the hazard lights'),
				open: 'Nothing changed the first time. The app looks in one more place now, so try it again.'
			},
			{
				id: 'brake-pedal',
				title: 'Brake pedal',
				steps: ['Press the brake pedal, and keep it down', 'Let it go'],
				hint: 'The car has to be in P.'
			},
			{
				id: 'parking-brake',
				title: 'Parking brake',
				steps: ['Set the parking brake', 'Release it'],
				hint: 'The car has to be in P.'
			},
			{
				id: 'gears',
				title: 'Gears',
				steps: ['Shift to R', 'Shift to N', 'Shift to D', 'Shift to B', 'Press P'],
				hint: 'Keep your foot on the brake the whole time, with nobody near the car.'
			},
			{ id: 'wiper-front', title: 'Front wipers', steps: onOff('the front wipers') },
			{ id: 'wiper-rear', title: 'Rear wiper', steps: onOff('the rear wiper') },
			{
				id: 'washer',
				title: 'Washer',
				steps: ['Pull the front washer', 'Let it go', 'Push for the rear washer', 'Let it go'],
				hint: held
			},
			{
				id: 'climate-temperature',
				title: 'Temperature',
				steps: ['Turn it up by 3 °C', 'Turn it back down']
			},
			{
				id: 'climate-fan',
				title: 'Fan speed',
				steps: [
					...[1, 2, 3, 4, 5, 6, 7].map((level) => `Set the fan to ${level}`),
					'Press AUTO again'
				]
			},
			{
				id: 'climate-direction',
				title: 'Air direction',
				steps: [
					'Blow at the body only',
					'Body and feet',
					'Feet only',
					'Feet and windshield',
					'Press AUTO again'
				],
				seconds: 5
			},
			{ id: 'climate-ac', title: 'A/C', steps: onOff('the A/C') },
			{
				id: 'climate-recirculation',
				title: 'Recirculation',
				steps: onOff('recirculation'),
				seconds: 5
			},
			{
				id: 'defrost-front',
				title: 'Windshield defrost',
				steps: onOff('the windshield defrost'),
				seconds: 5
			},
			{ id: 'defrost-rear', title: 'Rear defrost', steps: onOff('the rear defrost') },
			{
				id: 'seat-heat-driver',
				title: 'Driver’s seat heating',
				steps: onOff('the driver’s seat heating')
			},
			{
				id: 'seat-heat-passenger',
				title: 'Passenger’s seat heating',
				steps: onOff('the passenger’s seat heating')
			},
			{
				id: 'mode-ev',
				title: 'EV mode',
				steps: onOff('EV mode'),
				hint: 'Look at the dashboard, whether the car takes it.',
				open: 'Tried twice. Something showed while the button was pressed, and nothing about the mode.'
			},
			{
				id: 'mode-eco',
				title: 'ECO mode',
				steps: onOff('ECO mode'),
				open: 'Tried once. Something showed while the button was pressed, and nothing about the mode.'
			},
			{
				id: 'mode-power',
				title: 'PWR mode',
				steps: onOff('PWR mode'),
				open: 'Nothing changed the first time.'
			},
			{ id: 'cabin-lights', title: 'Cabin lights', steps: onOff('the cabin lights') }
		]
	},
	{
		title: 'From the other seats, and around the car',
		tasks: [
			{
				id: 'seat-passenger',
				title: 'Someone in the front passenger’s seat',
				steps: ['Let someone sit down, or put something heavy there', 'Take it away again']
			},
			{
				id: 'belt-passenger',
				title: 'Front passenger’s belt',
				steps: belt('the passenger’s'),
				open: 'Nothing changed the first time.'
			},
			{ id: 'belts-rear', title: 'Rear belts', steps: belt('a rear') },
			{ id: 'door-rl', title: 'Rear left door', steps: openClose('the rear left door') },
			{ id: 'door-rr', title: 'Rear right door', steps: openClose('the rear right door') },
			{ id: 'tailgate', title: 'Tailgate', steps: openClose('the tailgate') },
			{ id: 'hood', title: 'Hood', steps: openClose('the hood') }
		]
	}
];
export const tasks = groups.flatMap((group) => group.tasks);

/** Anything that isn't on the list, with the words David typed. The phone searches widely for it. */
export const freeTask = (title: string): Task => ({
	id: 'free',
	title,
	steps: ['Do it', 'Undo it']
});

export const command = (task: Task, wide: boolean) =>
	JSON.stringify({
		id: task.id,
		title: task.id === 'free' ? task.title : '',
		steps: task.steps.length,
		ms: (task.seconds ?? 3) * 1000,
		wide
	});

/** How the list marks one. */
export function mark(task: Task, tick: Discovery['ticks'][string] | undefined) {
	if (!tick) return undefined;
	if (tick === 'skipped') return { icon: 'x', words: 'Skipped' } as const;
	if (task.open) return { icon: 'help-circle', words: `Still open. ${task.open}` } as const;
	return tick === 'changed'
		? ({ icon: 'square-check', words: 'Found' } as const)
		: ({ icon: 'help-circle', words: 'Nothing changed' } as const);
}

/** The next one without a tick, after `id` and then from the top. */
export function nextTask(id: string | undefined, ticks: Discovery['ticks']): Task | undefined {
	const at = tasks.findIndex((task) => task.id === id);
	const order = [...tasks.slice(at + 1), ...tasks.slice(0, at + 1)];
	return order.find((task) => !(task.id in ticks) && task.id !== id);
}

const about = (seconds: number) =>
	seconds < 60 ? `about ${seconds} s` : `about ${Math.ceil(seconds / 60)} min`;

/** What the page says over the big button. */
export function status(item: DiscoveryItem, now: number): string {
	const left = `${item.answered} of ${item.of}`;
	switch (item.phase) {
		case 'waiting':
			if (item.needsParking) return 'The car has to stand still for a minute first.';
			return item.wide
				? `Looking at everything first, ${about(item.seconds)}. ${left} done.`
				: `Getting ready, ${left} done.`;
		case 'ready':
			return 'Ready';
		case 'timing': {
			const seconds = Math.ceil(((item.until ?? now) - now) / 1000);
			if (seconds > 0) return `${seconds}`;
			return item.wide
				? `Leave it like that, ${about(item.seconds)}. ${left} done.`
				: 'Leave it like that for a moment';
		}
		case 'silent':
			return 'The car doesn’t answer the questions for this one.';
		case 'finished':
			return 'Done';
	}
}

export const found = (changed: number) =>
	changed === 0
		? 'Nothing changed'
		: changed === 1
			? 'One value changed'
			: `${changed} values changed`;

/** Why the mode is off by itself. Leaving it needs no words. */
export function whyOff(ended: Discovery['ended']): string | undefined {
	if (ended === 'lost') return 'The connection to the car was lost, so the mode is off.';
	if (ended === 'idle') return 'Nobody tapped for 20 minutes, so the mode is off.';
}

/** Above this, the page closes: the speed matters more. */
export const closesAbove = 20;
