import { expect, test } from 'vitest';
import { blink, nag, wipe } from './rhythm';

/** Plays one as the scene does, and counts the frames. */
function play<T extends { next: number }>(rhythm: (ms: number) => T, forMs: number) {
	const seen: T[] = [];
	for (let at = 0; at < forMs; at += Math.max(seen.at(-1)!.next, 1)) seen.push(rhythm(at));
	return seen;
}

test('a turn signal blinks about 85 times a minute, on few frames', () => {
	const seen = play(blink, 7000);
	const flashes = seen.filter(({ level }, i) => level === 1 && seen[i - 1]?.level !== 1);
	expect(flashes).toHaveLength(10);
	expect(seen.length).toBeLessThan(90);
	expect(seen.every(({ level }) => level >= 0 && level <= 1)).toBe(true);
});

test('wipers go up, come back, and rest', () => {
	expect(wipe(0).angle).toBe(0);
	expect(wipe(650).angle).toBe(1);
	expect(wipe(1500)).toEqual({ angle: 0, next: 400 });
});

test('a belt reminds for ten seconds, then holds still', () => {
	expect(nag(900).worn).toBe(1);
	expect(nag(1800).worn).toBe(0);
	expect(nag(8900).worn).toBe(1);
	expect(nag(10_000)).toEqual({ worn: 0, next: Infinity });
	expect(play(nag, 20_000).length).toBeLessThan(300);
});
