import all from '../notes.json';

/** What one version brought. `src/notes.json` has them all, newest first. */
export interface Release {
	version: string;
	notes: string[];
}

export const releases: Release[] = all;

/** Below zero when `a` came before `b`. By number, so 0.10.0 comes after 0.9.0. */
export function compareVersions(a: string, b: string): number {
	const [left, right] = [a, b].map((version) => version.split('.').map(Number));
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const difference = (left[i] ?? 0) - (right[i] ?? 0);
		if (difference) return difference;
	}
	return 0;
}

/** This version's notes, if it has any, and the versions before it. */
export function whatsNew(version: string, from: Release[] = releases) {
	return {
		notes: from.find((release) => release.version === version)?.notes ?? [],
		earlier: from.filter((release) => compareVersions(release.version, version) < 0)
	};
}
