/** Where the names of the parts go around the picture, in pixels. */

export interface Anchor {
	text: string;
	x: number;
	y: number;
	/** The part's own side, for one near the middle of the picture. */
	side: number;
}
export interface Label extends Anchor {
	/** The middle of the text. */
	atX: number;
	atY: number;
}

const apart = 26;
const halfWidth = (text: string) => text.length * 4.2 + 6;

/**
 * Names go up and outward from the middle, and move down when they'd touch another one on the same side. A part outside
 * the box gets none.
 */
export function placeLabels(anchors: Anchor[], width: number, height: number): Label[] {
	const placed: Label[] = [];
	const inside = anchors.filter(({ x, y }) => x > 0 && x < width && y > 0 && y < height);
	for (const anchor of inside.sort((a, b) => a.y - b.y)) {
		const side =
			Math.abs(anchor.x - width / 2) < width * 0.13 ? anchor.side : Math.sign(anchor.x - width / 2);
		const reach = Math.min(96, width * 0.2);
		const half = halfWidth(anchor.text);
		const atX = Math.min(width - half - 12, Math.max(half + 12, anchor.x + side * reach));
		let atY = Math.max(16, anchor.y - 40);
		for (const other of placed) {
			const touching = Math.abs(other.atX - atX) < halfWidth(other.text) + half;
			if (touching && atY - other.atY < apart) atY = other.atY + apart;
		}
		if (atY < height - 12) placed.push({ ...anchor, atX, atY });
	}
	return placed;
}
