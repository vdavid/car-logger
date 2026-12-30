import { describe, expect, it } from 'vitest';
import type { CarState, Phase, Spot } from '../bridge';
import { circle, tilesFor, zoomFor } from './map';
import { driveLine, headline, lastDrive, needsHim, roughLine } from './parked';
import { lastKnown, read } from './reading';
import { locationLine } from './screen';
import type { Trip } from './trips';

const now = 1_798_473_600_000;
const hour = 3_600_000;
const state = (phase: Phase, more: Partial<CarState> = {}): CarState => ({
	now,
	link: { phase, since: now },
	signals: {},
	upload: { pending: 0 },
	app: { version: '0.6.0', built: '2026-12-28' },
	settings: { keepScreenOn: true, learnDoors: true, iconDot: true, adapterName: 'VLINK' },
	...more
});
const trip = (more: Partial<Trip> = {}): Trip => ({
	id: 'a',
	startedAt: now - 3 * hour,
	endedAt: now - 2 * hour,
	startKm: 100,
	endKm: 106,
	movingMs: 1000,
	electricMs: 710,
	running: false,
	...more
});
/** Trafalgar Square. */
const square = (radiusM = 10): Spot => ({ lat: 51.508, lon: -0.1281, radiusM });

describe('the headline without the car', () => {
	const parked = { at: now - 2 * hour };
	it('says since when it’s parked, and says what the app is up to, and has the button', () => {
		expect(headline(state('stopped', { parked }), [], now)).toEqual({
			title: 'Parked 2 h ago',
			note: undefined,
			canReconnect: true
		});
		expect(headline(state('connecting', { parked }), [], now)).toMatchObject({
			note: 'Looking for the car',
			canReconnect: true
		});
		const detail = 'Found the adapter, asking the car.';
		const link = { phase: 'connecting' as const, since: now, detail };
		expect(headline(state('connecting', { parked, link }), [], now)?.note).toBe(detail);
		expect(headline(state('adapter-only', { parked }), [], now)?.note).toBe('The car is off');
		// It has a message of its own, with the button.
		expect(headline(state('car-silent', { parked }), [], now)).toBeUndefined();
		expect(needsHim('car-silent')).toBe(true);
		expect(headline(state('adapter-only', { parked: { at: now - 9000 } }), [], now)?.title).toBe(
			'Parked just now'
		);
	});
	it('never says parked without the phone’s word for it', () => {
		const lost = headline(state('stopped'), [trip()], now);
		expect(lost?.title).toBe('Last connected 2 h ago');
	});
	it('says when there’s nothing yet, and leaves the word to a trouble', () => {
		expect(headline(state('stopped'), [], now)?.title).toBe('Nothing from the car yet');
		expect(headline(state('not-paired'), [], now)).toBeUndefined();
		expect(headline(state('not-paired', { parked }), [], now)?.title).toBe('Parked 2 h ago');
	});
});

describe('the last drive', () => {
	it('skips the running one, and those that went nowhere', () => {
		const list = [trip({ running: true }), trip({ id: 'b', movingMs: 0 }), trip({ id: 'c' })];
		expect(lastDrive(list)?.id).toBe('c');
		expect(lastDrive([])).toBeUndefined();
	});
	it('leaves out what nobody knows', () => {
		expect(driveLine(trip(), now).value).toBe('6 km, 71% electric');
		expect(driveLine(trip({ startKm: undefined }), now).value).toBe('1 h, 71% electric');
		expect(driveLine(trip({ startKm: undefined, endedAt: undefined }), now).value).toBe(
			'71% electric'
		);
	});
});

describe('last known values', () => {
	const signals = { hv_soc_pct: { num: 45, ts: now - 90 * 24 * hour, tier: 'medium' as const } };
	it('stay, however old, and are never live', () => {
		expect(read(state('stopped', { signals }), 'hv_soc_pct', now).kind).toBe('missing');
		for (const phase of ['stopped', 'live'] as const)
			expect(lastKnown(state(phase, { signals }), 'hv_soc_pct', now)).toMatchObject({
				kind: 'old',
				num: 45
			});
		const fresh = { hv_soc_pct: { ...signals.hv_soc_pct, ts: now } };
		expect(lastKnown(state('adapter-only', { signals: fresh }), 'hv_soc_pct', now).kind).toBe(
			'old'
		);
	});
});

describe('the map', () => {
	it('has only the tiles in sight, with the spot in the middle', () => {
		const tiles = tilesFor(square(), 16, 408, 190);
		expect(tiles.length).toBeLessThanOrEqual(6);
		const middle = tiles.find(({ path }) => path === 'tiles/16/32744/21792.png')!;
		expect(middle.left).toBeLessThanOrEqual(204);
		expect(middle.left + 256).toBeGreaterThan(204);
		expect(middle.top).toBeLessThanOrEqual(95);
		expect(middle.top + 256).toBeGreaterThan(95);
		for (const { left, top } of tiles) {
			expect(left > -256 && left < 408).toBe(true);
			expect(top > -256 && top < 190).toBe(true);
		}
	});
	it('never asks for one the phone wouldn’t give', () => {
		const xs = tilesFor(square(), 16, 5000, 5000).map(({ path }) => Number(path.split('/')[2]));
		expect(Math.min(...xs)).toBe(32_742);
		expect(Math.max(...xs)).toBe(32_746);
		expect(tilesFor(square(), 16, 0, 0)).toEqual([]);
	});
	it('goes further out until a rough spot fits', () => {
		expect(zoomFor(square(12), 190)).toBe(16);
		expect(zoomFor(square(143), 190)).toBe(15);
		expect(zoomFor(square(500), 190)).toBe(14);
		expect(circle(square(500), 14)).toBeLessThan(95);
	});
	it('says how rough it is only when it matters', () => {
		expect(roughLine(40)).toBeUndefined();
		expect(roughLine(143)).toBe('Rough spot: within 150 m');
	});
});

describe('the settings’ line about the parking spot', () => {
	it('offers a fix for each thing that’s missing', () => {
		expect(locationLine('on').fix).toBeUndefined();
		expect(locationLine(undefined).fix).toBeUndefined();
		for (const access of ['not-always', 'not-precise', 'no-permission', 'off'] as const)
			expect(locationLine(access).fix).toBeTruthy();
	});
});
