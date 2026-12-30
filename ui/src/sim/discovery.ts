import type { Discovery, DiscoveryItem } from '../bridge';

/**
 * Dev only: plays `Discovery.kt` with made-up requests. Everything that isn't a mirror has a request, and every step finds one value, but for the
 * driver's belt. `&paused` plays a car that moves.
 */
export function simDiscovery(changed: () => void) {
	const isPaused = new URLSearchParams(location.search).has('paused');
	let mode: Discovery | undefined;
	let steps = 1;
	let timers: ReturnType<typeof setTimeout>[] = [];
	const later = (ms: number, action: (item: DiscoveryItem) => void) =>
		timers.push(
			setTimeout(() => {
				if (!mode?.item) return;
				action(mode.item);
				changed();
			}, ms)
		);
	const finish = (item: DiscoveryItem) => {
		const isFound = item.id !== 'belt-driver';
		const change = {
			request: 'MADE-UP 1',
			byte: 0,
			mask: '01',
			from: item.step % 2 ? '01' : '00',
			to: item.step % 2 ? '00' : '01',
			back: false
		};
		item.results = [
			...item.results,
			{ step: item.step, changed: isFound ? 1 : 0, unanswered: 0, changes: isFound ? [change] : [] }
		];
		item.step++;
		item.phase = item.step < steps ? 'ready' : 'finished';
		if (item.phase === 'finished') mode!.ticks[item.id] = isFound ? 'changed' : 'nothing';
	};
	return {
		get state() {
			return mode && structuredClone(mode);
		},
		act(action: string, json: string) {
			const more = json ? JSON.parse(json) : {};
			const item = mode?.item;
			if (action === 'open')
				mode = { on: false, known: ['door-driver', 'belt-driver', 'door-passenger'], ticks: {} };
			if (action === 'open')
				mode!.known.push(...['window-driver', 'locks', 'hazard', 'gears', 'hood', 'tailgate']);
			if (action === 'close') mode = undefined;
			if (!mode) return;
			if (['choose', 'skip', 'drop', 'stop'].includes(action)) {
				timers.forEach(clearTimeout);
				timers = [];
			}
			if (action === 'start') Object.assign(mode, { on: true, ...(isPaused && { paused: true }) });
			if (action === 'stop') Object.assign(mode, { on: false, ended: 'left', item: undefined });
			if (action === 'reset') mode.ticks = {};
			if (action === 'skip' && item) mode.ticks[item.id] = 'skipped';
			if (action === 'skip' || action === 'drop') mode.item = undefined;
			if (action === 'choose') {
				const wide = more.wide || !mode.known.includes(more.id);
				steps = more.steps;
				mode.item = {
					id: more.id,
					title: more.title,
					step: 0,
					phase: 'waiting',
					wide,
					answered: 0,
					of: wide ? 60 : 2,
					unanswered: 0,
					seconds: wide ? 30 : 2,
					results: []
				};
				for (const share of [0.25, 0.5, 0.75])
					later(share * (wide ? 6000 : 1200), (item) => {
						item.answered = Math.floor(item.of * share);
					});
				later(wide ? 6000 : 1200, (item) => {
					item.answered = item.of;
					item.phase = 'ready';
				});
			}
			if (action === 'now' && item?.phase === 'ready') {
				item.phase = 'timing';
				item.until = Date.now() + more.ms || Date.now() + 3000;
				item.changing = false;
				later(2200, (item) => (item.changing = item.id !== 'belt-driver'));
				later(3900, finish);
			}
		}
	};
}
