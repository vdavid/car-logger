/** The one line under the car: the most urgent thing first, and nothing the car didn't say. */

import { doorsLine, openings, type OpeningNode, type Openness } from './doors';
import { howOpen, windows, type WindowsOpen } from './windows';

const counts = ['No', 'One', 'Two', 'Three', 'Four'];

function windowsLine(open: WindowsOpen): string | undefined {
	const named = windows.flatMap(({ place, name }) => {
		const words = howOpen(open[place] ?? 0);
		return words ? [`${name} ${words}`] : [];
	});
	if (named.length < 2) return named[0];
	return named.length === windows.length
		? 'All windows open'
		: `${counts[named.length]} windows open`;
}

/** Undefined when there's nothing to say. `open` is what makes the line stand out. */
export function carLine(
	doors: Record<OpeningNode, Openness>,
	open: WindowsOpen,
	locks: string | undefined
): { text: string; open: boolean } | undefined {
	const doorWords = doorsLine(doors);
	const windowWords = windowsLine(open);
	if (doorWords.open) {
		const more = windowWords && windowWords[0].toLowerCase() + windowWords.slice(1);
		return { text: more ? `${doorWords.text}, ${more}` : doorWords.text, open: true };
	}
	if (windowWords) return { text: windowWords, open: true };

	const lock = locks === 'locked' ? 'Locked' : locks === 'unlocked' ? 'Unlocked' : undefined;
	const unknown = openings.filter(({ node }) => doors[node] === 'unknown').length;
	const rest = unknown
		? // With the locks known, a list of what isn't says little.
			lock || unknown === openings.length
			? undefined
			: doorWords.text
		: windows.every(({ place }) => open[place] !== undefined)
			? 'All closed'
			: 'All doors closed';
	const text = lock && rest ? `${lock}, ${rest[0].toLowerCase()}${rest.slice(1)}` : (lock ?? rest);
	return text ? { text, open: false } : undefined;
}
