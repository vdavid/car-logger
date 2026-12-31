import { expect, it } from 'vitest';
import golden from '../../../catalog/showing-golden.json';
import { screenNames } from './navigate';
import { showing } from './showing';

/** The Android tests replay a record of the real car with these, and prove how old each value gets. After a change here, run them too. */
it('asks for what the phone’s tests have measured', () => {
	const all = {
		...Object.fromEntries(screenNames.map((name) => [name, showing(name, false)])),
		'car, inside': showing('car', true),
		'energy, drivetrain': showing('energy', false, undefined, true),
		blocks: showing('service', false, 'blocks'),
		twelve: showing('service', false, 'twelve')
	};
	expect(all).toEqual(golden);
});

it('asks for nothing while another page covers the numbers', () => {
	for (const name of screenNames) expect(showing(name, false, 'other')).toEqual({});
});
