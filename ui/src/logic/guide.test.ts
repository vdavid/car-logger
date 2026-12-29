import { describe, expect, it } from 'vitest';
import native from '../../../android/app/src/main/kotlin/com/veszelovszki/car/Links.kt?raw';
import { guideById, guides } from '../guides';
import { sources } from '../guides/sources';
import model from '../../model/prius-plus.glb?raw';
import { nodeOf } from '../car/guideParts';
import { cautionsOf, groupsOf, listsOf, minutesText, sourcesOf, stopsOf, thingKey } from './guide';

const stops = (id: string) => stopsOf(guideById(id)!);
const stop = (id: string, key: string) => stops(id).find((it) => it.key === key)!;

describe('the row of steps', () => {
	it('has every turn of a round, one after the other', () => {
		const swap = stops('tire-swap');
		const corners = swap.filter(({ turn }) => turn);
		expect(corners[0]).toMatchObject({ key: 'corners/fl/chock', turn: 'Front left' });
		expect(corners[8]).toMatchObject({ key: 'corners/fr/chock', turn: 'Front right' });
		expect(groupsOf(swap).map(({ turn }) => turn)).toEqual([
			undefined,
			'Front left',
			'Front right',
			'Rear right',
			'Rear left',
			undefined
		]);
	});
	it('has keys that stand for one step each', () => {
		for (const guide of guides) {
			const keys = stopsOf(guide).map(({ key }) => key);
			expect(new Set(keys).size, guide.id).toBe(keys.length);
			const things = listsOf(guide).flatMap(({ id, things }) =>
				things.map((it) => thingKey(id, it))
			);
			expect(new Set(things).size, guide.id).toBe(things.length);
		}
	});
	it('shows the corner that its turn is about', () => {
		expect(stop('tire-swap', 'corners/fl/wheel-off').picture.view.near).toBe('wheel-fl');
		const { view, turn } = stop('tire-swap', 'corners/rr/wheel-off').picture;
		expect(view).toMatchObject({ camera: 'right', near: 'wheel-rr' });
		expect(view.move?.part).toBe('wheel-rr');
		expect(turn).toEqual({ x: true, z: true });
		// The chock goes to the opposite corner.
		expect(stop('tire-swap', 'corners/rr/chock').picture.view).toMatchObject({
			camera: 'front-left',
			highlight: ['wheel-fl']
		});
		expect(stop('tire-swap', 'corners/fr/chock').picture.view.highlight).toEqual(['wheel-rl']);
		expect(stop('brake-check', 'rear-wheels/rl/pads').picture.view).toMatchObject({
			near: 'brake-pads-rear',
			off: ['wheel-rl']
		});
		expect(stop('wiper-blades', 'blades/passenger/lift').picture.view.near).toBe('wiper-right');
		expect(stop('rear-brakes', 'sides/right/pads-out').picture.view).toMatchObject({
			camera: 'rear-right',
			near: 'brake-pads-rear'
		});
	});
	it('never puts a chock at the wheel that goes up', () => {
		const opposite = { fl: 'rr', fr: 'rl', rr: 'fl', rl: 'fr' };
		for (const [corner, other] of Object.entries(opposite)) {
			const { highlight, camera } = stop('tire-swap', `corners/${corner}/chock`).picture.view;
			expect(highlight).toEqual([`wheel-${other}`]);
			expect(camera).toContain(other[0] === 'f' ? 'front' : 'rear');
		}
	});
	it('keeps the last picture, without its arrow', () => {
		const drip = stop('oil-change', 'drip').picture.view;
		expect(drip.near).toBe('drain-plug');
		expect(drip.move).toBeUndefined();
		expect(stops('oil-change')[0].picture.view).toEqual({ camera: 'front-left' });
	});
});

it('says how long it takes, roughly', () => {
	expect(minutesText([10, 15])).toBe('About 10–15 min');
	expect(minutesText([30, 60])).toBe('About 30–60 min');
	expect(minutesText([60, 90])).toBe('About 1–1½ hours');
	expect(minutesText([150, 300])).toBe('About 2½–5 hours');
});

describe('sources', () => {
	it('come once each, with their pages in order', () => {
		const lines = sourcesOf(guideById('oil-change')!);
		expect(lines[0].id).toBe('om-eu');
		expect(lines[0].pages).toEqual([...new Set(lines[0].pages)].sort((a, b) => a - b));
		expect(lines.filter(({ id }) => id === 'rm-oil')).toHaveLength(1);
		expect(lines.find(({ id }) => id === 'rm-oil')?.url).toBeUndefined();
	});
	it('have only links that the phone opens, and it has no others for them', () => {
		const list = native.match(/sources = setOf\(([\s\S]*?)\n {4}\)/)![1];
		const allowed = [...list.matchAll(/"([^"]+)"/g)].map(([, address]) => address);
		const shown = Object.values(sources).flatMap(({ url }) => url ?? []);
		expect(allowed.toSorted()).toEqual([...shown].sort());
	});
});

it('has every part of the guides in the 3D car, at each turn of a round', () => {
	const nodes = new Set([...model.matchAll(/"name":"([^"]+)"/g)].map(([, name]) => name));
	const missing = guides.flatMap((guide) =>
		stopsOf(guide).flatMap(({ key, picture: { view, turn } }) =>
			[
				view.near,
				...(view.highlight ?? []),
				...(view.show ?? []),
				...(view.ghost ?? []),
				...(view.off ?? []),
				view.move?.part
			]
				.flatMap((name) => (name ? nodeOf(name, turn) : []))
				// The app makes the other valves out of the one there is.
				.filter((name) => !nodes.has(name.replace(/^(tire-valve)-.*/, '$1')))
				.map((name) => `${guide.id} > ${key}: ${name}`)
		)
	);
	expect(missing).toEqual([]);
});

it('says to check the middle jack points wherever one lifts', () => {
	for (const guide of guides)
		for (const it of stopsOf(guide)) {
			const lifts =
				/floor jack|jack point in the middle/.test(it.step.do) && /^Lift/.test(it.step.do);
			if (lifts) expect(cautionsOf(it)[0].text, guide.id).toContain('owner’s manual');
		}
});
