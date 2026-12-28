import { liveNum, type Reading } from './reading';

/** The pack's nominal voltage, until the car has sent its blocks. */
const nominalVolts = 201.6;
/** Below this many amps the battery is resting, up to sensor noise. */
const restingAmps = 2;
/** The ends of the power bar. */
export const fullKw = 30;

/** The pack is its blocks in a row. An old answer is fine: it moves by a few percent only. */
export function packVolts(low: Reading, high: Reading, count: Reading): number {
	if (low.kind === 'missing' || high.kind === 'missing' || count.kind === 'missing')
		return nominalVolts;
	const volts = (((low.num ?? 0) + (high.num ?? 0)) / 2) * (count.num ?? 0);
	return volts > 0 ? volts : nominalVolts;
}

export type Direction = 'out' | 'in' | 'rest' | 'unknown';

export interface Flow {
	direction: Direction;
	/** Always positive. */
	kw: number;
	text: string;
}

export function engineOn(rpm: Reading): boolean | undefined {
	const value = liveNum(rpm);
	return value === undefined ? undefined : value > 0;
}

/** Only live values count: an arrow the wrong way is worse than none. */
export function powerFlow(current: Reading, rpm: Reading, speed: Reading, volts: number): Flow {
	const amps = liveNum(current);
	if (amps === undefined) return { direction: 'unknown', kw: 0, text: 'Power flow unknown' };
	const engine = engineOn(rpm);
	const moving = (liveNum(speed) ?? 0) > 0;
	const kw = (Math.abs(amps) * volts) / 1000;

	if (Math.abs(amps) < restingAmps)
		return {
			direction: 'rest',
			kw,
			text: engine && moving ? 'Engine drives' : 'Battery resting'
		};
	if (amps > 0) {
		const text = !moving
			? 'Battery in use'
			: engine === undefined
				? 'Battery helps drive'
				: engine
					? 'Engine and battery drive'
					: 'Driving on battery';
		return { direction: 'out', kw, text };
	}
	const text =
		engine === undefined
			? 'Battery charging'
			: engine
				? 'Engine charges battery'
				: moving
					? 'Braking charges battery'
					: 'Battery charging';
	return { direction: 'in', kw, text };
}

/** How far the bar goes from its middle, 0 to 1. */
export const barShare = (kw: number) => Math.min(1, kw / fullKw);
