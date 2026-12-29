/** What the phone says about each signal, from the same catalog. */
import type { CarState, SignalInfo } from '../bridge';
import catalog from '../../../catalog/signals.json';

/** Close enough to `SignalInfo.kt`, which decides in the app. */
const ecus: Record<string, string> = {
	'7E0': 'Engine',
	'7E2': 'Hybrid system',
	'7B0': 'Brakes and steering',
	'7C4': 'Climate',
	'7B3': 'Brakes and steering',
	'7D0': 'Dashboard',
	'7C0': 'Dashboard',
	'780': 'Body and lights',
	'750': 'Tires'
};
const commands: Record<string, string> = {
	'7E0 0142': 'Battery',
	'7E0 2128': 'Dashboard',
	'7E2 0146': 'Climate',
	'7E2 217D': 'Climate',
	...Object.fromEntries(
		['015B', '2181', '2187', '218A', '218E', '2192', '2195', '2198', '219B'].map((command) => [
			`7E2 ${command}`,
			'Battery'
		])
	)
};

interface Request {
	header?: string;
	sub_address?: string;
	command?: string;
	signals: { key: string; name: string; unit?: string; raw?: boolean }[];
}

export const simInfo: Record<string, SignalInfo> = Object.fromEntries(
	(catalog.requests as Request[]).flatMap(({ header = '', sub_address, command = '', signals }) =>
		signals.map(({ key, name, unit, raw }) => [
			key,
			{
				name,
				...(unit ? { unit } : {}),
				group: commands[`${header} ${command}`] ?? ecus[header] ?? 'Other',
				request: `${header}${sub_address ? `/${sub_address}` : ''} ${command}`,
				...(raw ? { raw } : {})
			}
		])
	)
);

/** What the real phone adds while All readings is open. */
export function withRaw(state: CarState): CarState {
	const signals = Object.fromEntries(
		Object.entries(state.signals).map(([key, signal], i) => [
			key,
			i % 3 ? { ...signal, changed: signal.ts - i * 47_000 } : signal
		])
	);
	if (state.link.phase === 'live')
		for (const [i, key] of Object.keys(simInfo).entries())
			if (simInfo[key].raw && i % 2)
				signals[key] = { text: 'A53C0017F2'.repeat(1 + (i % 5)), ts: state.now, tier: 'once' };
	return { ...state, signals };
}
