/**
 * What's on the open screen, and how many seconds old each value may get. The phone asks the car for those first, and the adapter only manages about three questions a
 * second, so nothing belongs in here that isn't on the screen. Keys that the car doesn't have cost nothing.
 */
import { openings } from './doors';
import type { ScreenName } from './navigate';
import { tires } from './places';
import { windows } from './windows';

type Wishes = Record<string, number>;

const wish = (seconds: number, ...keys: string[]): Wishes =>
	Object.fromEntries(keys.map((key) => [key, seconds]));

/** What moves by the second, and whatever has a number on the screen. */
const now = 3;
/** Temperatures and the fuel, which take minutes to change. There are many, and they would make the power, the charge, and the gear late. */
const calm = 5;
/** Whole kilometers, a lamp on the dashboard, and the wheels in the picture. */
const soon = 10;
/** What the Car screen has to wait for, since it shows more than the adapter can ask for in time: the speed, the gear, and the charge go first. */
const patient = 20;
/** Asking for all of these takes the adapter long. */
const costly = 30;

/** Any screen on the road warns of a hot engine, and the gear and the speed decide which screen opens. */
const always = { ...wish(now, 'speed_kmh', 'gear'), ...wish(20, 'coolant_c') };
const picture = wish(soon, 'parking_brake', 'steering_deg', 'odometer_km');
const lamps = wish(patient, 'lights', 'fog_front', 'fog_rear');
/** Behind the speed and the power on Drive, and with more around it on Car. */
const turn = { drive: wish(5, 'turn'), car: wish(6, 'turn') };

/** Of the pages over a screen, only those about the batteries have live values that somebody watches. */
export type Page = 'blocks' | 'twelve' | 'other';

/** `drivetrain`: Energy shows only what turns, with its numbers. */
export function showing(
	screen: ScreenName,
	inside: boolean,
	page?: Page,
	drivetrain = false
): Wishes {
	if (page === 'other') return {};
	if (page === 'blocks')
		return {
			...always,
			...wish(now, 'hv_block_1_v', 'hv_current_a', 'hv_soc_pct'),
			...wish(soon, 'hv_block_1_mohm')
		};
	if (page === 'twelve')
		return { ...always, ...wish(now, 'battery_12v_c'), ...wish(calm, 'battery_12v') };
	switch (screen) {
		case 'drive':
			return {
				...always,
				...picture,
				...lamps,
				...turn.drive,
				...wish(now, 'rpm', 'hv_current_a', 'hv_soc_pct')
			};
		case 'car':
			return {
				...always,
				...picture,
				...(inside
					? wish(
							calm,
							'cabin_c',
							'set_c',
							'ac_fan_level',
							'ac_w',
							'seat_heat_fl_c',
							'seat_heat_fr_c'
						)
					: {
							...lamps,
							...turn.car,
							...wish(now, 'hv_soc_pct'),
							...wish(patient, 'cabin_c', 'fuel_pct', 'outside_c'),
							...wish(6, 'locks', 'locks_more', ...openings.map(({ key }) => key)),
							...wish(costly, ...windows.map(({ key }) => key)),
							...wish(soon, ...tires.map(({ key }) => key))
						})
			};
		case 'energy':
			if (drivetrain)
				return {
					...always,
					// Speed and engine speed give all three speeds. The generator's own and the motor's, which come with their temperatures, only check that.
					...wish(now, 'rpm', 'hv_current_a', 'mg1_nm', 'mg2_nm'),
					...wish(calm, 'engine_nm', 'hv_soc_pct'),
					...wish(soon, 'mg1_rpm', 'mg2_rpm')
				};
			return {
				...always,
				...wish(now, 'rpm', 'hv_current_a', 'hv_soc_pct'),
				...wish(calm, 'coolant_c', 'mg1_c', 'mg2_c', 'inverter_c', 'hv_battery_c'),
				...wish(20, 'fuel_pct')
			};
		case 'service':
			return {
				...always,
				...wish(now, 'mil', 'fault_count', 'hv_block_min_v', 'hv_block_max_v'),
				...wish(now, 'fuel_trim_long_pct', 'since_codes_cleared_km'),
				...wish(calm, 'battery_12v')
			};
		case 'trips':
			return {};
	}
}
