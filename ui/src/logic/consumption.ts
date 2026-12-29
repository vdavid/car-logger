/**
 * Consumption while driving and after it. The phone counts liters and km (`FuelCount`), and this only compares them, always
 * with David's own trips. docs/specs/living-car.md, "Drive modes and consumption", says what shows when, and why.
 */

import type { FuelCount, TripSummary } from '../bridge';
import type { Fueling } from './crm';
import { number } from './format';
import { scaleColor, scaleOf, type Scale } from './fuel';
import type { IconName } from './icons';
import { electricShare, tripLength, type Trip } from './trips';

const second = 1000;
/** Below this, an average is mostly about the first corner. */
export const leastKm = 1;
/** Counted on less of the way than this, a trip's or a tank's average could be about another drive. */
const leastCounted = { trip: 0.9, tank: 0.5, sureTank: 0.8 };

const per100 = (liters: number, km: number) => (liters / km) * 100;

// Right now.

type Sample = NonNullable<FuelCount['trip']>;
export type Trend = 'falling' | 'rising' | 'steady';
export interface Meter {
	trip?: string;
	/** The last half minute, oldest first. */
	samples: Sample[];
	/** Undefined when the engine speed isn't known. */
	engine?: boolean;
	/** The first sample with the engine running, so a start isn't diluted by the quiet before it. */
	engineFrom: number;
	/** So slow that liters per 100 km say nothing. */
	slow: boolean;
	/** Where the last half minute takes the trip's average. */
	trend: Trend;
}
export const noMeter: Meter = { samples: [], engineFrom: 0, slow: true, trend: 'steady' };

const keep = 30 * second;
const nowSpan = 10 * second;
const silence = 10 * second;

const since = (samples: Sample[], from: number) => {
	const last = samples.at(-1);
	const first = samples.find(({ ts }) => ts >= from);
	if (!first || !last || last.ts <= first.ts) return undefined;
	return {
		ms: last.ts - first.ts,
		km: last.km - first.km,
		liters: last.liters - first.liters
	};
};

/** Km/h, l/100 km, and rpm have two edges each, so a value near one doesn't make the words flip. */
export function nextMeter(
	previous: Meter,
	trip: string | undefined,
	sample: Sample | undefined,
	rpm: number | undefined
): Meter {
	if (!sample || trip === undefined) return previous.samples.length ? noMeter : previous;
	const last = previous.samples.at(-1);
	const goesOn =
		trip === previous.trip &&
		last !== undefined &&
		sample.ts >= last.ts &&
		sample.ts - last.ts <= silence &&
		sample.liters >= last.liters &&
		sample.km >= last.km;
	const before = goesOn ? previous : noMeter;
	const engine = rpm === undefined ? undefined : rpm >= (before.engine ? 100 : 400);
	const added = !goesOn || sample.ts > last.ts;
	if (!added && engine === previous.engine) return previous;
	const samples = added
		? [...before.samples, sample].filter(({ ts }) => ts >= sample.ts - keep)
		: before.samples;
	const engineFrom = engine && !before.engine ? sample.ts : before.engineFrom;

	const short = since(samples, sample.ts - nowSpan);
	const kmh = short && (short.km / short.ms) * 3600 * second;
	const slow = kmh === undefined ? before.slow : kmh < (before.slow ? 20 : 12);

	const long = since(samples, 0);
	const average = averageOf(sample.liters, sample.km);
	let trend: Trend = 'steady';
	if (long && average && long.ms >= 15 * second && long.km >= 0.1) {
		const pull = per100(long.liters, long.km) / average - 1;
		const edge = (was: boolean) => (was ? 0.05 : 0.12);
		if (pull < -edge(before.trend === 'falling')) trend = 'falling';
		else if (pull > edge(before.trend === 'rising')) trend = 'rising';
	}
	return { trip, samples, engine, engineFrom, slow, trend };
}

export type Now =
	/** No fuel now. Not zero: the battery's energy came from fuel too, or will. */
	{ kind: 'off' } | { kind: 'per-100-km' | 'per-hour'; value: number };

export function nowOf({ samples, engine, engineFrom, slow }: Meter, now: number): Now | undefined {
	const last = samples.at(-1);
	if (!last || now - last.ts > silence || engine === undefined) return undefined;
	if (!engine) return { kind: 'off' };
	const part = since(samples, Math.max(last.ts - nowSpan, engineFrom));
	if (!part || part.ms < 2 * second) return undefined;
	if (slow) return { kind: 'per-hour', value: (part.liters / part.ms) * 3600 * second };
	return part.km > 0 ? { kind: 'per-100-km', value: per100(part.liters, part.km) } : undefined;
}

/** In halves, and whole from 10 on: it's no better than that, and calm digits don't pull the eye. */
export function nowText(now: Now): { value: string; unit?: string } {
	if (now.kind === 'off') return { value: 'Engine off' };
	const rough = (value: number) =>
		value >= 10 ? number(value) : number(Math.round(value * 2) / 2, 1);
	if (now.kind === 'per-hour') return { value: rough(now.value), unit: 'l/h' };
	return { value: now.value >= 30 ? '30+' : rough(now.value) };
}

// Averages.

export const averageOf = (liters: number | undefined, km: number | undefined) =>
	liters === undefined || km === undefined || km < leastKm ? undefined : per100(liters, km);

/** A trip's own. Undefined when the fuel was unknown for too much of it. */
export function tripConsumption(trip: TripSummary): number | undefined {
	const { fuelL, fuelKm, drivenKm } = trip;
	const length = tripLength(trip);
	if (fuelKm === undefined || drivenKm === undefined) return undefined;
	if (fuelKm < drivenKm * leastCounted.trip) return undefined;
	// Without the adapter, nobody measured the speed either. The odometer's length can be a whole km too long.
	if (length !== undefined && fuelKm < (length - 1) * leastCounted.trip) return undefined;
	return averageOf(fuelL, fuelKm);
}

export interface Tank {
	value: number;
	on: string;
	km: number;
	liters: number;
	/** In percent, when a part of the way is missing. */
	counted?: number;
	/** Enough was counted to drive against it. Otherwise it's only an estimate, on the Fuel page. */
	sure: boolean;
}
/** Since the last refuel. Too little of it counted, or too short a way, is none. */
export function tankOf(fuel: FuelCount | undefined): Tank | undefined {
	const tank = fuel?.tank;
	if (!tank || tank.countedKm < 20 || !(tank.km > 0)) return undefined;
	const share = Math.min(1, tank.countedKm / tank.km);
	if (share < leastCounted.tank) return undefined;
	return {
		value: per100(tank.liters, tank.countedKm),
		on: tank.on,
		km: tank.km,
		liters: tank.liters,
		counted: share < 0.95 ? Math.round(share * 100) : undefined,
		sure: share >= leastCounted.sureTank
	};
}

const dayMs = 24 * 60 * 60 * second;
/** The fuel log's tanks from this time of the year, whatever the year: a winter tank can't win against a summer one. */
export function seasonScale(fuelings: Fueling[], now: number): Scale | undefined {
	const year = 365.25 * dayMs;
	return scaleOf(
		fuelings
			.filter(({ on }) => {
				const away = Math.abs(now - Date.parse(on)) % year;
				return Math.min(away, year - away) <= 45 * dayMs;
			})
			.map(({ consumption }) => consumption)
	);
}

// Like with like.

const cold = 50;
/** Undefined when either doesn't say. */
function alike(a: TripSummary, b: TripSummary): boolean {
	if (a.id === b.id || a.outsideC === undefined || b.outsideC === undefined) return false;
	if (a.coolantStartC === undefined || b.coolantStartC === undefined) return false;
	return (
		Math.abs(a.outsideC - b.outsideC) <= 7 && a.coolantStartC < cold === b.coolantStartC < cold
	);
}

export interface Usual {
	value: number;
	scale: Scale;
	/** How many trips it's from. */
	count: number;
}
function usualOf(values: number[]): Usual | undefined {
	const scale = scaleOf(values);
	return scale && { value: scale.mid, scale, count: values.length };
}

/** What a trip had burned after so many km, between two of its marks. */
export function litersAt(trip: TripSummary, km: number): number | undefined {
	let [fromKm, fromLiters] = [0, 0];
	const ends =
		trip.fuelKm !== undefined && trip.fuelL !== undefined
			? [[trip.fuelKm, trip.fuelL] as [number, number]]
			: [];
	for (const [toKm, liters] of [...(trip.marks ?? []), ...ends]) {
		if (toKm >= km && toKm > fromKm)
			return fromLiters + ((liters - fromLiters) * (km - fromKm)) / (toKm - fromKm);
		[fromKm, fromLiters] = [toKm, liters];
	}
	return undefined;
}

/**
 * The average that similar trips had after the same distance. The first km with a cold engine take a lot, for every trip, so
 * comparing with whole trips would make every start look bad.
 */
export function usualBy(trips: Trip[], current: TripSummary | undefined, km: number) {
	if (!current || km < leastKm) return undefined;
	const averages = trips
		.filter((trip) => !trip.running && alike(trip, current) && tripConsumption(trip) !== undefined)
		.map((trip) => averageOf(litersAt(trip, km), km))
		.filter((value) => value !== undefined);
	return usualOf(averages);
}

export type Target =
	| ({ kind: 'usual' } & Usual)
	| { kind: 'tank'; value: number }
	/** Nothing fair to compare with yet, and this is why the number is high. */
	| { kind: 'cold' };

/** What the trip's average stands next to: the fairest number there is. */
export function targetOf(
	trips: Trip[],
	current: TripSummary | undefined,
	km: number,
	tank: Tank | undefined
): Target | undefined {
	const usual = usualBy(trips, current, km);
	if (usual) return { kind: 'usual', ...usual };
	const { coolantStartC } = current ?? {};
	if (km < 5)
		return coolantStartC !== undefined && coolantStartC < cold ? { kind: 'cold' } : undefined;
	return tank?.sure ? { kind: 'tank', value: tank.value } : undefined;
}

export interface Fact {
	label: string;
	icon: IconName;
	value: string;
	unit: string;
	color?: string;
}
/** What there's time to look at while the car stands. Facts nobody knows are missing. */
export function restFacts(
	tank: Tank | undefined,
	season: Scale | undefined,
	trip: TripSummary | undefined,
	checked: boolean
): Fact[] {
	const facts: Fact[] = [];
	if (tank?.sure)
		facts.push({
			label: checked ? 'Since refuel' : 'Since refuel, estimated',
			icon: 'gas-station',
			value: number(tank.value, 1),
			unit: 'l/100 km',
			color: scaleColor(tank.value, season)
		});
	const electric = trip && electricShare(trip);
	if (electric !== undefined)
		facts.push({ label: 'Electric', icon: 'engine-off', value: number(electric), unit: '%' });
	if (trip?.regenKwh !== undefined)
		facts.push({
			label: 'Won back',
			icon: 'arrow-back-up',
			value: number(trip.regenKwh, trip.regenKwh < 1 ? 2 : 1),
			unit: 'kWh'
		});
	return facts;
}

// After the drive.

/** Burning a liter puts about this much into the battery: 8.6 kWh in the fuel, a third of it left behind the generator. */
const kwhPerLiter = 2.8;
/** The Prius Plus's lithium battery: 56 cells of 5 Ah. */
const packKwh = 1;

export interface Reason {
	what: 'engine-off' | 'braking' | 'start' | 'battery';
	value: string;
	note?: string;
	/** Only where it's sure which way it works. */
	effect?: 'less' | 'more';
}
export interface Result {
	value: number;
	km: number;
	usual?: Usual;
	/** The lowest of the similar trips. */
	best?: number;
	reasons: Reason[];
}

const median = (values: (number | undefined)[]) => {
	const sorted = values.filter((value) => value !== undefined).sort((a, b) => a - b);
	return sorted.length < 5 ? undefined : sorted[Math.floor(sorted.length / 2)];
};
/** 0.03 l, but 0.1 l: more digits would claim too much. */
const aboutLiters = (liters: number) => `about ${number(liters, liters < 0.095 ? 2 : 1)} l`;

export function resultOf(trip: Trip, trips: Trip[]): Result | undefined {
	const value = tripConsumption(trip);
	if (value === undefined) return undefined;
	const km = trip.fuelKm!;
	const similar = trips.filter(
		(other) =>
			!other.running &&
			alike(other, trip) &&
			tripConsumption(other) !== undefined &&
			other.fuelKm! <= km * 1.6 &&
			other.fuelKm! >= km / 1.6
	);
	const averages = similar.map((other) => tripConsumption(other)!);
	const usual = usualOf(averages);
	const reasons: Reason[] = [];

	const electric = electricShare(trip);
	if (electric !== undefined) {
		const mid = usual && median(similar.map(electricShare));
		reasons.push({
			what: 'engine-off',
			value: `${electric}%`,
			note: mid === undefined ? undefined : `usually ${number(mid)}%`,
			effect:
				mid === undefined || Math.abs(electric - mid) < 5
					? undefined
					: electric > mid
						? 'less'
						: 'more'
		});
	}
	// More of it isn't better: it takes braking, and not having to brake wastes less.
	if (trip.regenKwh !== undefined && trip.regenKwh >= 0.01)
		reasons.push({
			what: 'braking',
			value: `${number(trip.regenKwh, 2)} kWh`,
			note: `worth ${aboutLiters(trip.regenKwh / kwhPerLiter)}`
		});
	if (trip.coolantStartC !== undefined)
		reasons.push({
			what: 'start',
			value: `${number(trip.coolantStartC)} °C`,
			note:
				trip.coolantStartC >= cold
					? 'still warm'
					: trip.warmKm === undefined
						? 'never got warm'
						: `warm after ${number(trip.warmKm, 1)} km`,
			effect: trip.coolantStartC < cold ? 'more' : undefined
		});
	if (trip.socStart !== undefined && trip.socEnd !== undefined) {
		const liters = ((trip.socEnd - trip.socStart) / 100) * (packKwh / kwhPerLiter);
		// On a short trip it can be a tenth of the number.
		if (Math.abs(liters) >= 0.005 && Math.abs(liters) >= trip.fuelL! * 0.03)
			reasons.push({
				what: 'battery',
				value: `${number(trip.socStart)}% to ${number(trip.socEnd)}%`,
				note:
					liters > 0
						? `${aboutLiters(liters)} went into the battery`
						: `${aboutLiters(-liters)} came from the battery`,
				effect: liters > 0 ? 'more' : 'less'
			});
	}
	return { value, km, usual, best: usual && Math.min(...averages), reasons };
}
