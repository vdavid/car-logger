import { describe, expect, it } from 'vitest';
import native from '../../../android/app/src/main/kotlin/com/veszelovszki/car/Links.kt?raw';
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
		expect(extras.source).toBe(`https://${car.links[0]}`);
		expect(extras.license.startsWith('CC BY 4.0 ')).toBe(true);
		expect(car.license).toContain('CC BY 4.0');
	});

	it('has only links that the phone opens, and the phone opens no others', () => {
		const list = native.match(/setOf\(([^)]*)\)/)![1];
		const allowed = [...list.matchAll(/"([^"]+)"/g)].map(([, address]) => address);
		const shown = new Set(all.flatMap(({ links }) => links.map((link) => `https://${link}`)));
		expect(allowed.toSorted()).toEqual([...shown].sort());
	});

	it('has the licenses of the versions in use', () => {
		expect(three).toBe(threeNow);
		expect(svelte).toBe(svelteNow);
	});
});
