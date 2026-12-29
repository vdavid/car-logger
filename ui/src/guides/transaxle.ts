/** The two transaxle guides share their first and last steps, and what's easy to mix up under there. */
import { neverOnAJack, startsByItself } from './shared';
import type { View, Warning } from './types';

export const under: View = {
	camera: 'under-front',
	raised: 'all',
	off: ['under-cover'],
	ghost: ['transaxle'],
	show: ['drain-plug', 'inverter-coolant-drain-plug']
};
export const warnings: Warning[] = [
	{
		level: 'danger',
		text: 'This belongs on a car lift. The whole car has to hang level, and four stands on a yard are the riskiest way to get there. Rent a lift for an hour if you can.'
	},
	neverOnAJack,
	startsByItself,
	{
		level: 'care',
		text: 'There are look-alike plugs under there, for the engine’s oil and for the hybrid’s coolant. Transaxle oil is thin and reddish. If something else comes out, close that plug, and check that fluid before you drive.'
	},
	{
		level: 'care',
		text: 'Use only Toyota ATF WS. Another oil can ruin the transaxle, and so can too little or too much.',
		source: ['om-eu#531', 'rm-transaxle-level']
	}
];
