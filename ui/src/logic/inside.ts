/** What Car's inside view is about. It's only offered when the car tells some of it. */

const insideKeys = [
	'cabin_c',
	'set_c',
	'ac_fan_level',
	'ac_w',
	'cabin_light',
	'seat_passenger',
	'seat_heat_fl_c',
	'seat_heat_fr_c',
	'belt_driver',
	'belt_passenger',
	'belt_2l',
	'belt_2c',
	'belt_2r',
	'belt_3l',
	'belt_3r'
];

export const hasInside = (has: (key: string) => boolean) => insideKeys.some(has);

export const frontSeats = [
	{ key: 'seat_heat_fl_c', place: 'seat-driver', name: 'Driver’s seat' },
	{ key: 'seat_heat_fr_c', place: 'seat-passenger', name: 'Passenger’s seat' }
] as const;
