import type { CarState } from '../bridge';
import { liveText, read } from './reading';

/** Keys as in the contract, `node` as in the model file. */
export const openings = [
	{ key: 'door_fl', node: 'door-fl', name: 'Front left door' },
	{ key: 'door_fr', node: 'door-fr', name: 'Front right door' },
	{ key: 'door_rl', node: 'door-rl', name: 'Rear left door' },
	{ key: 'door_rr', node: 'door-rr', name: 'Rear right door' },
	{ key: 'tailgate', node: 'tailgate', name: 'Tailgate' },
	{ key: 'hood', node: 'hood', name: 'Hood' }
] as const;

export type Opening = (typeof openings)[number];
export type OpeningNode = Opening['node'];
export type Openness = 'open' | 'closed' | 'unknown';

/** Only a live word counts. Anything else, an old one too, is unknown. */
export function openness(state: CarState | null, now: number): Record<OpeningNode, Openness> {
	const entry = ({ key, node }: Opening) => {
		const text = liveText(read(state, key, now));
		return [node, text === 'open' || text === 'closed' ? text : 'unknown'];
	};
	return Object.fromEntries(openings.map(entry)) as Record<OpeningNode, Openness>;
}

/** Two answers tell about the locks. It's locked only if neither says otherwise. */
export function locksOf(state: CarState | null, now: number): 'locked' | 'unlocked' | undefined {
	const [locks, more] = ['locks', 'locks_more'].map((key) => read(state, key, now));
	const words = [locks, more].map(liveText);
	if (words.includes('unlocked')) return 'unlocked';
	return words[0] === 'locked' && (more.kind === 'missing' || words[1] === 'locked')
		? 'locked'
		: undefined;
}

export function doorsLine(all: Record<OpeningNode, Openness>): { text: string; open: boolean } {
	const named = (wanted: Openness) => openings.filter(({ node }) => all[node] === wanted);
	const open = named('open');
	const unknown = named('unknown');
	if (open.length === 1) return { text: `${open[0].name} open`, open: true };
	if (open.length === 2)
		return { text: `${open[0].name} and ${open[1].name.toLowerCase()} open`, open: true };
	if (open.length > 2) return { text: `${open.length} open`, open: true };
	if (unknown.length === 0) return { text: 'All doors closed', open: false };
	if (unknown.length === openings.length) return { text: 'Doors unknown', open: false };
	if (unknown.length === 1) return { text: `${unknown[0].name} unknown`, open: false };
	return { text: `${unknown.length} doors unknown`, open: false };
}
