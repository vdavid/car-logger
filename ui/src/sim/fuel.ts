/** Dev only: a made-up fuel counter, for the scenes about consumption (`fuel-*`, `drive`). Nobody's numbers. */
import type { CarState, FuelCount, TripSummary } from '../bridge';

type Values = Record<string, number | string>;
const hour = 60 * 60_000;

/** An engine this size burns about a liter an hour while it idles, and more with its speed. */
const litersPerHour = (rpm: number) => (rpm < 400 ? 0 : 1 + Math.max(0, rpm - 1290) * 0.0045);
/** When the count starts, in the scene's seconds, so a still has a past. */
const from = -45;

/** What the phone would have counted by second `t`, with so much on the trip before the scene. */
export function counted(
	values: (t: number) => Values,
	t: number,
	now: number,
	before: { km: number; liters: number },
	checked = true
): FuelCount {
	let { km, liters } = before;
	const last = Math.floor(t);
	for (let at = from; at < last; at++) {
		const { speed_kmh, rpm } = values(at);
		km += Number(speed_kmh) / 3600;
		liters += litersPerHour(Number(rpm)) / 3600;
	}
	const day = new Date(now - 6 * 24 * hour).toISOString().slice(0, 10);
	return {
		checked,
		trip: { liters, km, ts: now - (t - last) * 1000 },
		tank: { on: day, km: 317 + km, countedKm: 281 + km, liters: 17.1 + liters }
	};
}

/** Liters after so many km. The first ones take more while the engine warms up. */
const burned = (km: number, foot: number, cold: boolean) =>
	0.051 * km * foot + (cold ? 0.11 * (1 - Math.exp(-km / 2)) : 0);
const marks = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200];

/** Gives trips what they burned, some with a heavier foot than others. */
export const withFuel = (trips: TripSummary[]): TripSummary[] =>
	trips.map((trip, i) => {
		const km = Math.max(0, trip.endKm! - trip.startKm!);
		const foot = 0.86 + ((i * 0.37) % 0.42);
		const cold = i % 5 !== 3;
		return {
			...trip,
			fuelKm: km,
			drivenKm: km,
			fuelL: burned(km, foot, cold),
			marks: marks.filter((at) => at <= km).map((at) => [at, burned(at, foot, cold)]),
			outsideC: 4 + ((i * 3) % 7) - 3,
			coolantStartC: cold ? 6 + (i % 5) : 64,
			warmKm: cold && km > 3 ? 2.4 + (i % 4) * 0.4 : undefined,
			regenKwh: km * (0.035 + (i % 4) * 0.006)
		};
	});

/** The trip that's running, or just ended, as the phone sums it up. */
export const summedUp = (
	trip: TripSummary,
	fuel: CarState['fuel'],
	more: Partial<TripSummary>
) => ({
	...trip,
	fuelKm: fuel?.trip?.km,
	drivenKm: fuel?.trip?.km,
	fuelL: fuel?.trip?.liters,
	outsideC: 4,
	coolantStartC: 7,
	warmKm: 2.6,
	regenKwh: 0.31,
	...more
});
