import { describe, expect, it } from 'vitest';
import gradle from '../../../android/app/build.gradle.kts?raw';
import { compareVersions, releases, whatsNew } from './notes';

describe('the notes', () => {
	it('cover the version that Android builds', () => {
		const version = gradle.match(/versionName = "([^"]+)"/)?.[1];
		expect(version).toBeDefined();
		expect(
			releases.map((release) => release.version),
			`Version ${version} needs notes at the top of ui/src/notes.json`
		).toContain(version);
	});
	it('are newest first, each version once, and none is empty', () => {
		for (const [i, { version, notes }] of releases.entries()) {
			expect(version).toMatch(/^\d+\.\d+\.\d+$/);
			expect(notes.length, version).toBeGreaterThan(0);
			expect(notes.every((note) => note.trim())).toBe(true);
			if (i) expect(compareVersions(releases[i - 1].version, version)).toBeGreaterThan(0);
		}
	});
});

describe('what’s new', () => {
	const some = ['0.10.0', '0.9.0', '0.2.0'].map((version) => ({ version, notes: [version] }));
	const earlier = (version: string) => whatsNew(version, some).earlier.map((r) => r.version);

	it('has this version’s notes, and the versions before it', () => {
		expect(whatsNew('0.9.0', some).notes).toEqual(['0.9.0']);
		expect(earlier('0.9.0')).toEqual(['0.2.0']);
		expect(earlier('0.10.0')).toEqual(['0.9.0', '0.2.0']);
	});
	it('works for a version without notes', () => {
		expect(whatsNew('0.9.5', some).notes).toEqual([]);
		expect(earlier('0.9.5')).toEqual(['0.9.0', '0.2.0']);
	});
});
