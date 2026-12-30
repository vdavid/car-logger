/** Where a history chart puts its lines and words. */
import { isoDay } from './trips';

/** Undefined values leave a gap. */
export interface ChartPoint {
	at: number;
	value?: number;
}

/** Round steps that give about three to five lines. */
export function valueTicks(min: number, max: number): { ticks: number[]; decimals: number } {
	const rough = (max - min) / 4 || 1;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = [1, 2, 5, 10].map((it) => it * power).find((it) => it >= rough * 0.999)!;
	const ticks: number[] = [];
	for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++)
		ticks.push(i * step);
	return { ticks, decimals: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
}

const minute = 60_000;
const day = 24 * 60 * minute;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** By the phone's own clock and calendar: hours within a day, dates up to four months, then months, then years. At most `count` of them. */
export function timeTicks(from: number, to: number, count: number): { at: number; text: string }[] {
	const span = to - from;
	const two = (value: number) => String(value).padStart(2, '0');
	if (span < 2 * day) {
		const step =
			[1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 720].find((it) => span / (it * minute) <= count)! *
			minute;
		const start = new Date(from);
		start.setHours(0, 0, 0, 0);
		const ticks = [];
		for (let at = start.getTime(); at <= to; at += step)
			if (at >= from) {
				const date = new Date(at);
				ticks.push({ at, text: `${two(date.getHours())}:${two(date.getMinutes())}` });
			}
		return ticks;
	}
	const start = new Date(from);
	const isDays = span <= 120 * day;
	const step = isDays
		? [1, 2, 7, 14, 28, 56].find((it) => span / (it * day) <= count)!
		: ([1, 2, 3, 6, 12, 24, 60, 120].find((it) => span / (it * 30.4 * day) <= count) ?? 240);
	const ticks = [];
	for (let i = 0; i < 500; i++) {
		const date = isDays
			? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1 + i * step)
			: new Date(start.getFullYear(), (Math.floor(start.getMonth() / step) + 1 + i) * step, 1);
		if (date.getTime() > to) break;
		ticks.push({
			at: date.getTime(),
			text: isDays
				? isoDay(date).slice(5)
				: date.getMonth() === 0
					? String(date.getFullYear())
					: months[date.getMonth()]
		});
	}
	return ticks;
}

/** One path per unbroken run. A run of one is a dot, drawn by a round line end. */
export function pathOf(
	points: ChartPoint[],
	x: (at: number) => number,
	y: (value: number) => number
): string {
	let isOpen = false;
	let path = '';
	points.forEach(({ at, value }, i) => {
		if (value === undefined) {
			isOpen = false;
			return;
		}
		const place = `${x(at).toFixed(1)} ${y(value).toFixed(1)}`;
		path += isOpen ? `L${place}` : `M${place}`;
		if (!isOpen && points[i + 1]?.value === undefined) path += 'h.01';
		isOpen = true;
	});
	return path;
}

export const nearestAt = (stops: number[], at: number) =>
	stops.reduce((best, it) => (Math.abs(it - at) < Math.abs(best - at) ? it : best));
