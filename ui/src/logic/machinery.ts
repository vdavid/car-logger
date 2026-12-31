/** Energy's list next to the turning parts: how fast each one turns, and which way its power goes. */
import type { Drivetrain } from './drivetrain';
import { kilowatts, type Tone } from './energy';
import { number } from './format';

/** So many times slower than the real ones, the parts in the picture turn. At full speed they'd be a blur. */
export const slower = 200;

export interface Row {
	name: string;
	tone: Tone;
	speed: string;
	/** Missing when its torque isn't known, since then nobody knows what it does. */
	power?: string;
}

/** What rounds to 0.2 kW or less is friction, and no work. */
const work = 0.3;
/** Tens are enough: the last digit would only flicker. */
const speedOf = (rpm: number) => `${number(10 * Math.round(Math.abs(rpm) / 10))} rpm`;

/** One of the two motors. Either of them can drive, and either can charge. */
function electric(kw: number | undefined): Pick<Row, 'tone' | 'power'> {
	if (kw === undefined) return { tone: 'quiet' };
	if (kw >= work) return { tone: 'out', power: `${kilowatts(kw)} of drive` };
	if (kw <= -work) return { tone: 'in', power: `${kilowatts(-kw)} of electricity` };
	return { tone: 'quiet', power: 'No load' };
}
function engine({ engine, kw, burns }: Drivetrain): Pick<Row, 'tone' | 'power'> {
	if (!engine || engine.rpm < 400) return { tone: 'quiet', power: 'Off' };
	if (burns === false) return { tone: 'quiet', power: 'No petrol' };
	return {
		tone: 'fuel',
		power: kw.engine === undefined ? undefined : `${kilowatts(Math.max(0, kw.engine))} from petrol`
	};
}

/** Nothing here is about a while ago, so it's empty unless the speeds are known right now. */
export function machineryRows(now: Drivetrain): Row[] {
	if (now.state !== 'live' || !now.engine || !now.generator || !now.motor) return [];
	return [
		{ name: 'Engine', speed: speedOf(now.engine.rpm), ...engine(now) },
		{ name: 'Generator', speed: speedOf(now.generator.rpm), ...electric(now.kw.generator) },
		{ name: 'Motor', speed: speedOf(now.motor.rpm), ...electric(now.kw.motor) }
	];
}

/** How to read the picture, or why nothing turns in it. */
export function machineryNote({ state, missing }: Drivetrain): string {
	switch (state) {
		case 'live':
			return `Shown ${number(slower)} times slower`;
		case 'doubtful':
			return 'The last readings contradict each other, so nothing turns.';
		case 'waiting':
			return `No recent reading of ${missing.map((one) => (one === 'speed' ? 'the car’s speed' : 'the engine’s speed')).join(' and ')}, so nothing turns.`;
	}
}
