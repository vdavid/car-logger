/** What the two motors and the engine would answer in a scene, made up from its speed, engine speed, and current. All of it fits together. */
import { generatorOf, motorPerKmh, ringPerKmh } from '../logic/drivetrain';

type Values = Record<string, number | string>;
const volts = 202;
const perKw = (rpm: number) => (rpm * Math.PI) / 30_000;

export function withShafts(values: Values): Values {
	const { speed_kmh: speed, rpm, hv_current_a: amps } = values;
	if (typeof speed !== 'number' || typeof rpm !== 'number' || typeof amps !== 'number')
		return values;
	const kmh = values.gear === 'R' ? -speed : speed;
	const [sun, motor] = [generatorOf(rpm, kmh * ringPerKmh), kmh * motorPerKmh];
	// An engine that runs gives about what it's most thrifty at, and the generator holds against it.
	const engine = rpm < 400 ? 0 : speed || amps < 0 ? 35 + rpm / 60 : 4;
	const holds = (-engine * 30) / 108;
	const left = (amps * volts) / 1000 - holds * perKw(sun);
	return {
		...values,
		mg1_rpm: Math.round(sun),
		mg2_rpm: Math.round(motor),
		mg1_nm: Math.round(holds * 8) / 8,
		mg2_nm: Math.abs(motor) < 50 ? 0 : Math.round((8 * left) / perKw(motor)) / 8,
		engine_nm: Math.round(engine)
	};
}
