/** What's wrong with the car right now, in the order it matters. */

import type { CarState } from '../bridge';
import { doorsLine, openness } from './doors';
import { faults, number, plural } from './format';
import { parseFaults } from './faultNames';
import { liveNum, liveText, read } from './reading';

export const hotCoolant = 110;
/** Below this the 12 V battery is nearly empty, whether or not the car is charging it. */
export const lowVolts = 11.8;
/** Blocks this far apart are worth a look. */
export const wideSpread = 0.3;
/** Percent. An engine that corrects its mixture by more has a reason, like a vacuum leak or a tired sensor. */
export const normalTrim = 10;

/** Only live values warn, except stored codes, which don't go away by themselves. */
export function troublesOf(car: CarState | null, now: number): string[] {
	const get = (key: string) => read(car, key, now);
	const list: string[] = [];
	const coolant = liveNum(get('coolant_c'));
	if (coolant !== undefined && coolant >= hotCoolant) list.push('Engine is too hot');

	const moving = (liveNum(get('speed_kmh')) ?? 0) > 0;
	if (moving) {
		const doors = doorsLine(openness(car, now));
		if (doors.open) list.push(doors.text);
		if (liveText(get('parking_brake')) === 'on') list.push('Parking brake is on');
		if (liveText(get('belt_driver')) === 'off') list.push('Your belt is off');
		if (liveText(get('belt_passenger')) === 'off') list.push('Passenger’s belt is off');
	}

	const summary = faults(get('mil'), get('fault_count'));
	const codes = get('fault_codes');
	const named = codes.kind === 'missing' ? [] : parseFaults(codes.text ?? '');
	if (summary.bad) list.push(summary.text);
	else if (named.length) list.push(plural(named.length, 'fault code', 'fault codes'));

	const volts = liveNum(get('battery_12v'));
	if (volts !== undefined && volts < lowVolts) list.push('12 V battery is low');
	return list;
}

/** Rounded as it's shown, so “0.30 V apart” never gets two different verdicts. */
export function spreadOf(low: number, high: number): { volts: number; wide: boolean } {
	const volts = Math.round(Math.max(0, high - low) * 100) / 100;
	return { volts, wide: volts > wideSpread };
}

/** What the engine has learned to add to its fuel, or take away. */
export function trimText(percent: number): string {
	const rounded = Math.round(percent);
	if (rounded === 0) return 'Spot on';
	return `${number(Math.abs(rounded))}% ${rounded > 0 ? 'extra' : 'less'} fuel`;
}
