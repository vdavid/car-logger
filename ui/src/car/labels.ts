/** Where words go on and around the picture, in pixels. */

/** A place on the car, as the picture reports it: `wheel-fl`, `door-fl`, `tailgate`, `seat-driver`, or a part's name on Energy. */
export interface Anchor {
	text: string;
	x: number;
	y: number;
	/** The part's own side, for one near the middle of the picture. */
	side: number;
	/** Energy only: the part works right now. */
	lit?: boolean;
	/** Guides only: a word that's on the part, a part that's easy to mix up with the lit one, or one that's no good for this. */
	kind?: 'mark' | 'other' | 'wrong';
}

/** Words that want to be somewhere. */
export interface Wish {
	/** The middle of the text, where it'd stand if nothing were in the way. */
	x: number;
	y: number;
	/** The text's reach to both sides, up, and down. */
	half: number;
	up: number;
	down: number;
	/** What it's about, with a line to it: always, or only from far away. */
	to?: { x: number; y: number; line: 'always' | 'far' };
}
export type Placed<T> = T & {
	atX: number;
	atY: number;
	/** Where its line starts. */
	from?: { x: number; y: number };
};
interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** Between two texts, and to the edge. */
const gap = 5;
const far = 34;
/** On its side, the picture reaches up under the header, whose words come first. */
export const headerOverlap = 44;

/** Everywhere around a point, the nearest first. Sideways steps are cheap, since lines of text are flat. */
const around = (() => {
	const steps: [number, number][] = [];
	for (let dx = -240; dx <= 240; dx += 8)
		for (let dy = -240; dy <= 240; dy += 6) steps.push([dx, dy]);
	const cost = ([dx, dy]: [number, number]) => Math.hypot(dx, dy * 1.3);
	return steps.sort((a, b) => cost(a) - cost(b));
})();

const touch = (a: Box, b: Box) =>
	a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether a line runs through a box: what's left of it after each edge has cut it. */
function crosses(box: Box, x0: number, y0: number, x1: number, y1: number): boolean {
	let [from, to] = [0, 1];
	for (const [start, change, low, high] of [
		[x0, x1 - x0, box.left, box.right],
		[y0, y1 - y0, box.top, box.bottom]
	]) {
		if (Math.abs(change) < 1e-6) {
			if (start < low || start > high) return false;
			continue;
		}
		const [a, b] = [(low - start) / change, (high - start) / change];
		from = Math.max(from, Math.min(a, b));
		to = Math.min(to, Math.max(a, b));
	}
	return from < to;
}

/**
 * Gives each its place in turn: where it wants to be, or as near as the edges and the ones before it allow. Texts never
 * touch each other, and one without room is left out. While there's a way, lines keep off the texts too, and texts off the places.
 */
export function fit<T extends Wish>(
	wishes: T[],
	width: number,
	height: number,
	top = 0
): Placed<T>[] {
	const boxes: Box[] = [];
	const lines: [number, number, number, number][] = [];
	const placed: Placed<T>[] = [];
	const points = wishes.flatMap(({ to }) => to ?? []);
	for (const wish of wishes) {
		const { half, up, down, to } = wish;
		const [minX, maxX] = [half + gap, width - half - gap];
		const [minY, maxY] = [top + up + gap, height - down - gap];
		if (minX > maxX || minY > maxY) continue;
		const x = Math.min(maxX, Math.max(minX, wish.x));
		const y = Math.min(maxY, Math.max(minY, wish.y));
		const at = (strict: boolean) => {
			for (const [dx, dy] of around) {
				const [atX, atY] = [x + dx, y + dy];
				if (atX < minX || atX > maxX || atY < minY || atY > maxY) continue;
				const box = {
					left: atX - half - gap,
					right: atX + half + gap,
					top: atY - up - gap,
					bottom: atY + down + gap
				};
				if (boxes.some((other) => touch(box, other))) continue;
				const away = to && Math.hypot(atX - to.x, atY - to.y);
				const drawn =
					to && (to.line === 'always' || Math.hypot(atX - wish.x, atY - wish.y) > far) && away;
				const line = drawn ? ([to.x, to.y, atX, atY] as const) : undefined;
				if (strict) {
					if (
						points.some(
							({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom
						)
					)
						continue;
					if (lines.some((other) => crosses(box, ...other))) continue;
					if (line && boxes.some((other) => crosses(other, ...line))) continue;
				}
				return { box, atX, atY, line };
			}
		};
		const found = at(true) ?? at(false);
		if (!found) continue;
		const { box, atX, atY, line } = found;
		boxes.push(box);
		if (line) lines.push([...line]);
		placed.push({ ...wish, atX, atY, from: line && { x: line[0], y: line[1] } });
	}
	return placed;
}

/** About how far a text reaches to each side, at this size in pixels. A bit much is better than touching. */
export const reachOf = (text: string, size: number) => (text.length * size * 0.56) / 2;

/** Names with a line to their place go up and outward from the middle. A place outside the box gets none. */
export function named(anchor: Anchor, width: number, height: number): Wish | undefined {
	const { x, y, text } = anchor;
	if (x <= 0 || x >= width || y <= 0 || y >= height) return undefined;
	const side = Math.abs(x - width / 2) < width * 0.13 ? anchor.side : Math.sign(x - width / 2);
	return {
		x: x + side * Math.min(96, width * 0.2),
		y: y - 40,
		half: reachOf(text, 16),
		up: 11,
		down: 11,
		to: { x, y, line: 'always' }
	};
}

export function placeLabels<T extends Anchor>(
	anchors: T[],
	width: number,
	height: number,
	top = 0
): Placed<T & Wish>[] {
	const wishes = anchors
		.toSorted((a, b) => a.y - b.y)
		.flatMap((anchor) => {
			const wish = named(anchor, width, height);
			return wish ? [{ ...anchor, ...wish }] : [];
		});
	return fit(wishes, width, height, top);
}
