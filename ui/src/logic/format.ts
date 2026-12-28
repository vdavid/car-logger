import type { Reading } from './reading';

export const dash = '–';
const thin = '\u2009';

/** 380 123, with thin spaces and a real minus. */
export function number(value: number, decimals = 0): string {
	const [whole, rest] = Math.abs(value).toFixed(decimals).split('.');
	const grouped = whole.replace(/\B(?=(\d{3})+$)/g, thin);
	const text = rest ? `${grouped}.${rest}` : grouped;
	return value < 0 && /[1-9]/.test(text) ? `−${text}` : text;
}

/** Whole kilometers already driven, so 380 123.9 is still 380 123, as on the dashboard. */
export const odometer = (km: number) => number(Math.floor(km));

export function numberOr(reading: Reading, decimals = 0): string {
	return reading.kind === 'missing' || reading.num === undefined
		? dash
		: number(reading.num, decimals);
}

export function ago(ms: number): string {
	const seconds = Math.floor(ms / 1000);
	if (seconds < 1) return 'just now';
	if (seconds < 60) return `${seconds} s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 48) return `${hours} h ago`;
	return `${number(Math.floor(hours / 24))} days ago`;
}

export const ageOf = (reading: Reading) => (reading.kind === 'old' ? ago(reading.age) : undefined);

export function plural(count: number, one: string, many: string): string {
	return `${number(count)} ${count === 1 ? one : many}`;
}

/** What's waiting on the phone, and since when. */
export function upload(
	state: { pending: number; lastSuccess?: number; error?: string },
	now: number
) {
	const last =
		state.lastSuccess === undefined
			? 'nothing sent yet'
			: `last sent ${ago(Math.max(0, now - state.lastSuccess))}`;
	return state.pending === 0
		? {
				main: state.lastSuccess === undefined ? 'Nothing to send yet' : 'All sent',
				note: state.lastSuccess === undefined ? undefined : last
			}
		: { main: `${plural(state.pending, 'reading', 'readings')} waiting`, note: last };
}

export function faults(mil: Reading, count: Reading): { text: string; bad: boolean; age?: string } {
	const age = ageOf(count) ?? ageOf(mil);
	const lamp = mil.kind === 'missing' ? undefined : mil.text;
	const codes = count.kind === 'missing' ? undefined : count.num;
	const some = codes ? plural(codes, 'fault code', 'fault codes') : undefined;
	if (lamp === 'on')
		return { text: some ? `Engine light on, ${some}` : 'Engine light on', bad: true, age };
	if (some) return { text: some, bad: true, age };
	if (codes === 0) return { text: 'None', bad: false, age };
	return { text: dash, bad: false };
}

/** Kilometers since the trip started, never negative. */
export function tripKm(startKm: number | undefined, odometerNow: Reading): number | undefined {
	if (startKm === undefined || odometerNow.kind === 'missing' || odometerNow.num === undefined)
		return undefined;
	return Math.max(0, odometerNow.num - startKm);
}
