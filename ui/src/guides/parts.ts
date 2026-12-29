/**
 * Everything a step can point at, by the name its node has in the 3D car. What each one is:
 * docs/specs/guides-3d-parts.md.
 */
export const partNames = [
	// Under the car
	'jack-point-front',
	'jack-point-rear',
	'jack-point-fl',
	'jack-point-fr',
	'jack-point-rl',
	'jack-point-rr',
	'under-cover',
	'under-cover-flap',
	'drain-plug',
	'oil-filter',
	'transaxle-fill-plug',
	'transaxle-drain-plug',
	'inverter-coolant-drain-plug',
	'radiator-drain-cock',
	'exhaust',
	// In the engine bay
	'oil-dipstick',
	'oil-filler-cap',
	'engine-coolant-tank',
	'inverter-coolant-tank',
	'brake-fluid-tank',
	'air-filter-box',
	'air-filter',
	'engine',
	'engine-cover',
	'ignition-coil',
	'spark-plug',
	'inverter',
	'orange-cables',
	'transaxle',
	'radiator',
	'radiator-hoses',
	// Between the hood and the windshield
	'wiper-left',
	'wiper-right',
	'cowl-cover',
	'cowl-brace',
	'cowl-tray',
	'wiper-motor',
	// At the wheels
	'wheel-fl',
	'wheel-fr',
	'wheel-rl',
	'wheel-rr',
	'wheel-nuts',
	'wheel-hub',
	'tire-valve',
	'brake-disc-front',
	'brake-disc-rear',
	'brake-caliper-front',
	'brake-caliper-rear',
	'brake-bracket-rear',
	'brake-pads-front',
	'brake-pads-rear',
	'brake-slide-pins-rear',
	// Inside
	'glove-box',
	'cabin-filter-cover',
	'cabin-air-filter',
	'battery-vent',
	'hybrid-battery',
	'dashboard',
	'air-vents',
	'brake-pedal',
	'parking-brake-pedal',
	// In the boot
	'battery-12v',
	'battery-12v-minus',
	'boot-side-box-right',
	// Lights
	'lamps-front',
	'lamps-rear',
	'lamps-plate',
	// The skin
	'hood',
	'body',
	'windshield'
] as const;

export type PartName = (typeof partNames)[number];
