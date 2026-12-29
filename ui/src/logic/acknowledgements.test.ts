import { describe, expect, it } from 'vitest';
import model from '../../model/prius-plus.glb?raw';
import svelteNow from '../../node_modules/svelte/LICENSE.md?raw';
import threeNow from '../../node_modules/three/LICENSE?raw';
import svelte from '../licenses/svelte.txt?raw';
import three from '../licenses/three.txt?raw';
import { acknowledgements, unwrapped } from './acknowledgements';

const all = acknowledgements.flatMap(({ credits }) => credits);

describe('acknowledgements', () => {
	it('brings the text of every license that asks for it', () => {
		for (const { name, license, text } of all)
			if (/MIT|Apache|Open Font/.test(license ?? ''))
				expect(text, name).toMatch(/Copyright|Apache License/);
	});

	it('changes only the line breaks in a license', () => {
		const words = (text: string) => text.trim().split(/\s+/);
		for (const { text } of all) if (text) expect(words(unwrapped(text))).toEqual(words(text));
		expect(unwrapped('One\n  two\n\nthree\n')).toBe('One two\n\nthree');
	});

	it('credits the 3D car as its file does', () => {
		const extras = JSON.parse(model.match(/"extras":(\{[^{}]*"license"[^{}]*\})/)![1]);
		const car = all.find(({ name }) => name === extras.title)!;
		expect(extras.author).toContain(car.by);
		expect(extras.source).toBe(`https://${car.link}`);
		expect(extras.license.startsWith('CC BY 4.0 ')).toBe(true);
		expect(car.license).toContain('CC BY 4.0');
	});

	it('has the licenses of the versions in use', () => {
		expect(three).toBe(threeNow);
		expect(svelte).toBe(svelteNow);
	});
});
