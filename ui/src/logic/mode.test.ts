import { describe, expect, it } from 'vitest';
import type { CarState, Phase } from '../bridge';
import { lostFor, nextMode, parked, parkedAfterReverse, stillFor, type Mode } from './mode';

const start = 1_800_000_000_000;
interface Moment {
	kmh?: number;
	gear?: string;
	phase?: Phase;
}
/** Plays moments, each lasting some seconds, with five looks a second as on the phone. Gives the mode after each. */
function play(...moments: [seconds: number, moment: Moment][]): Mode[] {
	let mode = parked;
	let now = start;
	return moments.map(([seconds, { kmh, gear, phase = 'live' }]) => {
		for (let i = 0; i < seconds * 5; i++) {
			now += 200;
			const signals = {
				...(kmh !== undefined && { speed_kmh: { num: kmh, ts: now, tier: 'fast' } }),
				...(gear && { gear: { text: gear, ts: now, tier: 'fast' } })
			};
			mode = nextMode(mode, { now, link: { phase, since: 0 }, signals } as CarState, now);
		}
		return mode;
	});
}
const driving = (...moments: Parameters<typeof play>) => play(...moments).map((m) => m.driving);
const enough = parkedAfterReverse / 1000;

describe('parked or a red light', () => {
	it('is parked in P at once', () => {
		expect(
			driving([5, { kmh: 40, gear: 'D' }], [1, { kmh: 0, gear: 'D' }], [0.2, { kmh: 0, gear: 'P' }])
		).toEqual([true, true, false]);
		// The last speed can still be on its way.
		expect(driving([5, { kmh: 4, gear: 'D' }], [0.2, { kmh: 2, gear: 'P' }])[1]).toBe(false);
	});
	it('doesn’t believe a P at speed', () => {
		expect(driving([5, { kmh: 60, gear: 'P' }])).toEqual([true]);
	});
	it('is parked a few seconds after reversing', () => {
		const reversing: [number, Moment][] = [
			[20, { kmh: 12, gear: 'D' }],
			[2, { kmh: 0, gear: 'R' }],
			[8, { kmh: 4, gear: 'R' }]
		];
		expect(driving(...reversing, [enough - 1, { kmh: 0, gear: 'R' }]).at(-1)).toBe(true);
		expect(driving(...reversing, [enough + 1, { kmh: 0, gear: 'R' }]).at(-1)).toBe(false);
		expect(driving(...reversing, [enough + 1, { kmh: 0, gear: 'N' }]).at(-1)).toBe(false);
		// It stays parked, and correcting the spot starts over.
		expect(
			driving(
				...reversing,
				[60, { kmh: 0, gear: 'R' }],
				[2, { kmh: 2, gear: 'R' }],
				[enough + 1, { kmh: 0, gear: 'R' }]
			).slice(-3)
		).toEqual([false, true, false]);
	});
	it('drives on after a three-point turn', () => {
		expect(
			driving(
				[20, { kmh: 30, gear: 'D' }],
				[4, { kmh: 4, gear: 'R' }],
				[3, { kmh: 0, gear: 'D' }],
				[5, { kmh: 10, gear: 'D' }],
				[60, { kmh: 0, gear: 'D' }]
			)
		).toEqual([true, true, true, true, true]);
	});
	it('waits out a red light', () => {
		expect(driving([20, { kmh: 40, gear: 'D' }], [80, { kmh: 0, gear: 'D' }])[1]).toBe(true);
		// Also one it rolled up to in N.
		expect(
			driving(
				[20, { kmh: 40, gear: 'D' }],
				[5, { kmh: 9, gear: 'N' }],
				[80, { kmh: 0, gear: 'N' }]
			)[2]
		).toBe(true);
	});
	it('doesn’t take a pause while backing out of a spot for parking', () => {
		expect(
			driving(
				[5, { kmh: 0, gear: 'P' }],
				[1, { kmh: 0, gear: 'R' }],
				[3, { kmh: 3, gear: 'R' }],
				[20, { kmh: 0, gear: 'R' }]
			)
		).toEqual([false, true, true, true]);
	});
	it('goes by the time while a source can’t tell which of two gears it is', () => {
		const either = 'P/N';
		const drive: [number, Moment] = [20, { kmh: 40, gear: 'D' }];
		expect(driving(drive, [stillFor / 1000 - 1, { kmh: 0, gear: either }])[1]).toBe(true);
		expect(driving(drive, [stillFor / 1000 + 1, { kmh: 0, gear: either }])[1]).toBe(false);
		// Long at a red light in D already, so now it's most likely parked.
		expect(driving(drive, [120, { kmh: 0, gear: 'D' }], [1, { kmh: 0, gear: either }])).toEqual([
			true,
			true,
			false
		]);
		// Rolling, it's surely N, and that changes nothing.
		const back: [number, Moment] = [4, { kmh: 4, gear: 'R' }];
		expect(
			driving(drive, back, [2, { kmh: 2, gear: either }], [enough + 1, { kmh: 0, gear: either }])
		).toEqual([true, true, true, false]);
		expect(driving([60, { kmh: 0, gear: either }])).toEqual([false]);
	});
	it('goes by the time alone without a gear', () => {
		const drive: [number, Moment] = [20, { kmh: 40 }];
		expect(driving(drive, [stillFor / 1000 - 1, { kmh: 0 }])[1]).toBe(true);
		expect(driving(drive, [stillFor / 1000 + 1, { kmh: 0 }])[1]).toBe(false);
	});
	it('remembers when the car last moved, not when it was last heard', () => {
		const [moving, still] = play([20, { kmh: 40, gear: 'D' }], [50, { kmh: 0, gear: 'D' }]);
		expect(still.at).toBe(moving.at);
	});
	it('keeps driving through a dropout, also one at a long red light', () => {
		const lost = (seconds: number): [number, Moment] => [seconds, { phase: 'connecting' }];
		const light: [number, Moment][] = [
			[20, { kmh: 40, gear: 'D' }],
			[200, { kmh: 0, gear: 'D' }]
		];
		expect(driving(...light, lost(lostFor / 1000 - 1)).at(-1)).toBe(true);
		expect(driving(...light, lost(lostFor / 1000 + 1)).at(-1)).toBe(false);
	});
});
