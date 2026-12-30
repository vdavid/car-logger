/** The 12 V battery: what the car says while it charges it, and what a rested one says about how full it is. docs/specs/battery-history.md has the sources. */
import type { CrmCar, ServiceEntry } from './crm';
import { median, type AdapterReading } from './history';

/** EnerSys' wait after charging, for an open voltage that says something. */
export const restedMs = 4 * 3_600_000;
/** From here on something charges it. */
export const chargingVolts = 13.2;
const enoughPairs = 3;

/** How far off the adapter's voltmeter is, in volts, by the car's own at the same time. Undefined until there are a few. */
export function adapterOff(readings: AdapterReading[]): number | undefined {
	const pairs = readings.flatMap(({ mv, carMv }) =>
		carMv === undefined ? [] : [(mv - carMv) / 1000]
	);
	return pairs.length < enoughPairs ? undefined : median(pairs.slice(-9));
}

/** Volts at 100, 75, 50, 25, and 0%, from two makers of AGM batteries: East Penn (form 0004) and EnerSys (Odyssey manual). */
const tables = [
	[12.8, 12.6, 12.3, 12.0, 11.8],
	[12.9, 12.6, 12.2, 11.9, 11.5]
];
/** The adapter counts in tenths. */
const doubt = 0.1;

function percentIn(table: number[], volts: number): number {
	if (volts >= table[0]) return 100;
	for (let i = 1; i < table.length; i++)
		if (volts >= table[i])
			return 100 - 25 * i + (25 * (volts - table[i])) / (table[i - 1] - table[i]);
	return 0;
}
/** From the lowest to the highest that the tables and the adapter's doubt allow, in steps of 5. */
export function fullness(volts: number): [low: number, high: number] {
	const low = Math.min(...tables.map((table) => percentIn(table, volts - doubt)));
	const high = Math.max(...tables.map((table) => percentIn(table, volts + doubt)));
	// Without the rounding, 12.6 + 0.1 is a hair under 12.7.
	const steps = (percent: number) => Math.round(percent * 1000) / 5000;
	return [Math.floor(steps(low)) * 5, Math.ceil(steps(high)) * 5];
}

export interface Resting {
	at: number;
	volts: number;
	/** How long the car had been off. */
	since: number;
	/** Undefined unless it rested long enough, and the adapter was checked against the car. */
	full?: [low: number, high: number];
}
/** The adapter's readings of a battery that nothing charged. */
export function restingOf(readings: AdapterReading[]): Resting[] {
	const off = adapterOff(readings);
	return readings.flatMap(({ at, mv, sinceCar }) => {
		const volts = mv / 1000 - (off ?? 0);
		// No resting battery has that much, so the car was on.
		if (!sinceCar || volts >= chargingVolts) return [];
		const full = sinceCar >= restedMs && off !== undefined ? fullness(volts) : undefined;
		return [{ at, volts, since: sinceCar, full }];
	});
}

export type OwnVolts = Partial<Record<'accessory' | 'on' | 'load' | 'ready', number>>;
export interface OwnCheck {
	/** YYYY-MM-DD */
	on: string;
	entry: ServiceEntry;
	/** On the car's display: the first press of the button, the second, everything on, and READY. Missing if the comment wasn't clear. */
	volts?: OwnVolts;
}
const number = String.raw`(\d{1,2}(?:[.,]\d{1,2})?)\s*v(?:olts?)?\b`;
/** The first match wins. */
const labels: [keyof OwnVolts, RegExp][] = [
	['ready', /\b(ready|engine|running)\b/i],
	['load', /\b(appliances?|everything|load|all on|lights)\b/i],
	['accessory', /\b(acc|accessory|on 1|first)\b/i],
	['on', /\b(on 2|on|second|ignition)\b/i]
];
const makesSense = (kind: string, volts: number) =>
	kind === 'ready' ? volts >= 13 && volts <= 15.5 : volts >= 8 && volts < 13;

/** Only when it's sure: four of them with "then" between, or each right behind its label. Anything odd makes all of it unknown. */
export function voltsIn(comment: string): OwnVolts | undefined {
	const row = new RegExp(
		String.raw`^\W*${Array(4)
			.fill(number)
			.join(String.raw`\s*,?\s*then\s+`)}`,
		'i'
	).exec(comment);
	const value = (text: string) => Number(text.replace(',', '.'));
	const found: Record<string, number> = {};
	if (row)
		['accessory', 'on', 'load', 'ready'].forEach((kind, i) => (found[kind] = value(row[i + 1])));
	else
		for (const [, label, volts] of comment.matchAll(
			new RegExp(String.raw`(?:^|[.;\n,]\s*)([a-z][a-z0-9 ]{0,24}?)\s*[:=]\s*${number}`, 'gi')
		)) {
			const kind = labels.find(([, pattern]) => pattern.test(label))?.[0];
			if (!kind || kind in found) return undefined;
			found[kind] = value(volts);
		}
	const all = Object.entries(found);
	return all.length > 1 && all.every(([kind, volts]) => makesSense(kind, volts))
		? found
		: undefined;
}

const keys: Record<string, keyof OwnVolts> = {
	battery_12v_no_load: 'accessory',
	battery_12v_on: 'on',
	battery_12v_load: 'load',
	battery_12v_ready: 'ready'
};
/** The owner's checks from the service log, oldest first. */
export function ownChecks(car: CrmCar | undefined): OwnCheck[] {
	return (car?.service ?? [])
		.filter(({ category }) => /(^|\/)12 ?v battery check$/i.test(category))
		.map((entry) => {
			const sent = entry.readings.filter(({ key }) => Object.hasOwn(keys, key));
			const volts = sent.length
				? Object.fromEntries(sent.map(({ key, value }) => [keys[key], value]))
				: entry.comment
					? voltsIn(entry.comment)
					: undefined;
			return { on: entry.on, entry, volts };
		})
		.sort((a, b) => a.on.localeCompare(b.on));
}
