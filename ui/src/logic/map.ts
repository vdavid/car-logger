/** Which map tiles go where around the car. The usual web map: 256 pixels a tile, twice as many each zoom. */

import type { Spot } from '../bridge';

const tileSize = 256;
/** The phone hands out tiles for these zooms, up to two away from the car's own (`Tile.isAround` in Kotlin). */
const closest = 16;
const furthest = 14;
const reach = 2;

const metersPerPixel = (lat: number, zoom: number) =>
	(156_543.034 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;

/** How big the circle around a rough spot is, in pixels. */
export const circle = (spot: Spot, zoom: number) => spot.radiusM / metersPerPixel(spot.lat, zoom);

/** As close as the circle fits. */
export function zoomFor(spot: Spot, height: number): number {
	for (let zoom = closest; zoom > furthest; zoom--)
		if (circle(spot, zoom) <= height * 0.42) return zoom;
	return furthest;
}

export interface Placed {
	path: string;
	left: number;
	top: number;
}

/** Only the ones in sight, with the spot in the middle. */
export function tilesFor(spot: Spot, zoom: number, width: number, height: number): Placed[] {
	const world = tileSize * 2 ** zoom;
	const x = ((spot.lon + 180) / 360) * world;
	const y = ((1 - Math.asinh(Math.tan((spot.lat * Math.PI) / 180)) / Math.PI) / 2) * world;
	const [left, top] = [Math.round(x - width / 2), Math.round(y - height / 2)];
	const range = (from: number, length: number, middle: number) => {
		const center = Math.floor(middle / tileSize);
		const first = Math.max(Math.floor(from / tileSize), center - reach);
		const last = Math.min(Math.floor((from + length - 1) / tileSize), center + reach);
		return Array.from({ length: last - first + 1 }, (_, i) => first + i);
	};
	if (!width || !height) return [];
	return range(top, height, y).flatMap((row) =>
		range(left, width, x).map((column) => ({
			path: `tiles/${zoom}/${column}/${row}.png`,
			left: column * tileSize - left,
			top: row * tileSize - top
		}))
	);
}
