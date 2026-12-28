import { describe, expect, it } from 'vitest';
import type { Mode } from './mode';
import { choose, firstScreen, justNow, navigate, type Navigation } from './navigate';

const now = 10_000_000;
const parked: Mode = { driving: false, at: 0 };
const driving = (at = now): Mode => ({ driving: true, at });
const settingOff = (nav: Navigation) => navigate(nav, parked, driving(), now);

describe('setting off', () => {
	it('opens Drive', () => {
		expect(settingOff(firstScreen).screen).toBe('drive');
		expect(settingOff(choose('trips', now - justNow)).screen).toBe('drive');
	});
	it('waits when David just picked something, then opens Drive without a tap', () => {
		const held = settingOff(choose('trips', now - 1000));
		expect(held.screen).toBe('trips');
		const at = (later: number) =>
			navigate(held, driving(), driving(now + later), now + later).screen;
		expect(at(justNow - 1001)).toBe('trips');
		expect(at(justNow - 1000)).toBe('drive');
	});
	it('keeps Energy when it was just picked', () => {
		const nav = settingOff(choose('energy', now - 1000));
		expect(navigate(nav, driving(), driving(), now + 60 * 60_000).screen).toBe('energy');
	});
	it('drops the waiting change when David picks again', () => {
		settingOff(choose('trips', now - 1000));
		const nav = choose('car', now + 5000);
		expect(navigate(nav, driving(), driving(), now + 60 * 60_000).screen).toBe('car');
	});
});

describe('parking', () => {
	const stopped = now - 90_000;
	const parking = (nav: Navigation) => navigate(nav, driving(stopped), parked, now);
	it('opens Car, also from a screen picked during the drive', () => {
		expect(parking({ ...firstScreen, screen: 'drive' }).screen).toBe('car');
		expect(parking(choose('energy', stopped - 1000)).screen).toBe('car');
	});
	it('leaves a screen picked since the car stopped', () => {
		expect(parking(choose('service', stopped + 1000)).screen).toBe('service');
	});
	it('forgets a waiting Drive', () => {
		const nav = parking({ screen: 'trips', chosenAt: now - 1000, waiting: true });
		expect(navigate(nav, parked, parked, now + 60_000).screen).toBe('trips');
	});
});

it('changes nothing in between', () => {
	const nav = choose('trips', now - 60 * 60_000);
	expect(navigate(nav, parked, parked, now)).toBe(nav);
	expect(navigate(nav, driving(), driving(), now)).toBe(nav);
});
