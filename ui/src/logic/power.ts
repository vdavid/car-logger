import type { Reading } from './reading';

/** The pack's nominal voltage, until the car has sent its blocks. */
const nominalVolts = 201.6;
/** The ends of the power bar. */
export const fullKw = 30;

/** The pack is its blocks in a row. An old answer is fine: it moves by a few percent only. */
export function packVolts(low: Reading, high: Reading, count: Reading): number {
	if (low.kind === 'missing' || high.kind === 'missing' || count.kind === 'missing')
		return nominalVolts;
	const volts = (((low.num ?? 0) + (high.num ?? 0)) / 2) * (count.num ?? 0);
	return volts > 0 ? volts : nominalVolts;
}

/** How far the bar goes from its middle, 0 to 1. */
export const barShare = (kw: number) => Math.min(1, kw / fullKw);
