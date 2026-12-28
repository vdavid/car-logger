/** How the fuel numbers compare with the car's own history, and the curve of its consumption. */
import type { Fueling } from './crm';

/** The low, middle, and high marks of a history: its lowest tenth is all green, its highest tenth all red. */
export interface Scale {
	low: number;
	mid: number;
	high: number;
}
const enough = 5;

const quantile = (sorted: number[], share: number) => {
	const at = (sorted.length - 1) * share;
	const below = Math.floor(at);
	const next = sorted[Math.min(below + 1, sorted.length - 1)];
	return sorted[below] + (next - sorted[below]) * (at - below);
};

/** Nothing with too short a history, or one without any difference: a color would claim too much. */
export function scaleOf(values: (number | undefined)[]): Scale | undefined {
	const sorted = values.filter((value) => value !== undefined).sort((a, b) => a - b);
	if (sorted.length < enough) return undefined;
	const [low, mid, high] = [0.1, 0.5, 0.9].map((share) => quantile(sorted, share));
	return low < mid && mid < high ? { low, mid, high } : undefined;
}

/** Green when low, yellow in the middle, red when high. */
export function scaleColor(value: number, scale: Scale | undefined): string | undefined {
	if (!scale) return undefined;
	const { low, mid, high } = scale;
	const [from, to, share] =
		value < mid
			? ['low', 'mid', (value - low) / (mid - low)]
			: ['mid', 'high', (value - mid) / (high - mid)];
	const percent = Math.round(Math.min(1, Math.max(0, share)) * 100);
	return `color-mix(in srgb, var(--scale-${to}) ${percent}%, var(--scale-${from}))`;
}

/** Prices compare only within their own currency. */
export const priceScale = (fuelings: Fueling[], currency: string) =>
	scaleOf(fuelings.filter((it) => it.currency === currency).map((it) => it.pricePerLiter));

export interface Point {
	from: string;
	on: string;
	/** Halfway between the two fuelings, since that's when the fuel burned. */
	at: number;
	value: number;
}
/** Oldest first. The first fueling has nothing before it to count from. */
export function consumptionPoints(fuelings: Fueling[]): Point[] {
	const sorted = fuelings.toSorted((a, b) => a.on.localeCompare(b.on));
	return sorted.flatMap(({ on, consumption }, i) => {
		if (i === 0 || consumption === undefined) return [];
		const from = sorted[i - 1].on;
		return { from, on, at: (Date.parse(from) + Date.parse(on)) / 2, value: consumption };
	});
}

export const nearest = (points: Point[], at: number) =>
	points.reduce((best, point) => (Math.abs(point.at - at) < Math.abs(best.at - at) ? point : best));

/** Winter is December to February and summer June to August, each fading in and out over a month. */
export function seasonStops(from: number, to: number) {
	const stops = [];
	const last = new Date(to).getUTCFullYear() + 1;
	for (let year = new Date(from).getUTCFullYear() - 1; year <= last; year++)
		for (const [month, season, strength] of [
			[1, 'winter', 1],
			[2, 'winter', 0],
			[4, 'summer', 0],
			[5, 'summer', 1],
			[7, 'summer', 1],
			[8, 'summer', 0],
			[10, 'winter', 0],
			[11, 'winter', 1]
		] as const)
			stops.push({ at: Date.UTC(year, month, 15), season, strength });
	return stops;
}

export function yearStarts(from: number, to: number) {
	const years = [];
	for (let year = new Date(from).getUTCFullYear() + 1; Date.UTC(year, 0) < to; year++)
		years.push({ year, at: Date.UTC(year, 0) });
	return years;
}

/** A smooth line through every point that never swings past them, so it can't show a value that wasn't there. */
export function smoothPath(points: [x: number, y: number][]): string {
	if (!points.length) return '';
	const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0] || 1));
	const tangents = points.map((_, i) => {
		if (i === 0) return slopes[0] ?? 0;
		if (i === slopes.length) return slopes[i - 1];
		const [a, b] = [slopes[i - 1], slopes[i]];
		return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
	});
	const text = (value: number) => value.toFixed(1);
	return points
		.map(([x, y], i) => {
			if (i === 0) return `M${text(x)} ${text(y)}`;
			const [px, py] = points[i - 1];
			const third = (x - px) / 3;
			return `C${[px + third, py + tangents[i - 1] * third, x - third, y - tangents[i] * third, x, y].map(text).join(' ')}`;
		})
		.join('');
}
