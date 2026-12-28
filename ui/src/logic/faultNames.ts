/** Plain names for the codes a hybrid Toyota is likely to store. Others show with their area only. */
const names: Record<string, string> = {
	P0101: 'Air flow sensor reads wrong',
	P0102: 'Air flow sensor signal too low',
	P0103: 'Air flow sensor signal too high',
	P0115: 'Coolant temperature sensor',
	P0116: 'Coolant temperature sensor reads wrong',
	P0117: 'Coolant temperature sensor signal too low',
	P0118: 'Coolant temperature sensor signal too high',
	P0125: 'Engine warms up too slowly',
	P0128: 'Thermostat, engine stays too cool',
	P0171: 'Too much air in the fuel mix',
	P0172: 'Too much fuel in the fuel mix',
	P0300: 'Misfires in several cylinders',
	P0301: 'Misfires in cylinder 1',
	P0302: 'Misfires in cylinder 2',
	P0303: 'Misfires in cylinder 3',
	P0304: 'Misfires in cylinder 4',
	P0325: 'Knock sensor',
	P0335: 'Crankshaft sensor',
	P0340: 'Camshaft sensor',
	P0401: 'Too little exhaust recirculation',
	P0420: 'Catalytic converter works poorly',
	P0560: 'Voltage of the 12 V system',
	P0A0D: 'High-voltage safety switch',
	P0A78: 'Inverter for the motor',
	P0A7A: 'Inverter for the generator',
	P0A7F: 'Hybrid battery is wearing out',
	P0A80: 'Hybrid battery needs replacing',
	P0A93: 'Inverter cooling',
	P0A94: 'Voltage converter in the inverter',
	P0AA6: 'High-voltage insulation'
};
const areas: Record<string, string> = {
	P: 'Engine or hybrid system',
	B: 'Body and comfort',
	C: 'Brakes and steering',
	U: 'Connection between the car’s computers'
};

export interface Fault {
	code: string;
	name: string;
}

export function parseFaults(text: string): Fault[] {
	const codes = text
		.toUpperCase()
		.split(',')
		.map((code) => code.trim())
		.filter(Boolean);
	return [...new Set(codes)].map((code) => ({
		code,
		name: names[code] ?? areas[code[0]] ?? 'Unknown code'
	}));
}
