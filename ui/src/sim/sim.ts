/**
 * Dev only: plays the Android half. `?scene=city`, `&t=8` to hold it still at eight seconds in, `&from=60` to start there, `&screen=energy` to open a
 * screen and stay there, `&past=blocks` (or `faults`, `twelve`, `health`, `egr`) for a page behind Service, `&trips=none` for a phone without any, and
 * `&info=none` for one that doesn't say what its signals are.
 */
import type { CarState } from '../bridge';
import { simBad, simCrm, simProgress, simSnoozed } from './crm';
import { simDiscovery } from './discovery';
import { simHealth } from './health';
import { simHistory } from './history';
import { simInfo, withRaw } from './info';
import { scenes, simTrips } from './scenes';

export function install() {
	const query = new URLSearchParams(location.search);
	const name = query.get('scene') ?? 'real-parked';
	const scene = scenes[name] ?? scenes['real-parked'];
	const held = query.has('t') ? Number(query.get('t')) : undefined;
	const start = Date.now() - Number(query.get('from') ?? 0) * 1000;
	const settings: CarState['settings'] = {
		keepScreenOn: true,
		learnDoors: true,
		iconDot: true,
		adapterName: 'VLINK'
	};
	let readingsOpen = false;
	let settingsOpen = false;
	/** When Reconnect was tapped. What comes out of it is the scene again. */
	let tapped = -Infinity;
	const steps = [
		'Looking for the adapter.',
		'Found the adapter, getting it ready.',
		'Found the adapter, asking the car.'
	];
	/** These stand still in the middle of their last half minute, so their clock does too. */
	const past = name === 'drive' ? Math.floor(held ?? 0) : name.startsWith('fuel-') ? 40 : 0;
	const paused = held !== undefined && past ? Date.now() : undefined;
	const discovery = simDiscovery(() => send());
	const send = () => {
		const now = paused ?? Date.now();
		if (held !== undefined && name === 'link-lost') {
			const before = scene(0, now - held * 1000);
			if (before) window.car?.receive(before);
		}
		const state = scene(held ?? (now - start) / 1000, now);
		if (!state) return;
		const more = readingsOpen ? withRaw(state) : state;
		const detail = steps[Math.floor((Date.now() - tapped) / 2000)];
		if (detail) more.link = { phase: 'connecting', detail, since: tapped, reconnecting: true };
		window.car?.receive({
			...more,
			settings: { ...settings },
			discovery: discovery.state,
			...(settingsOpen && { pairedDevices: ['Car kit', 'Headphones', 'V-LINK'] })
		});
	};
	const snoozed: Record<string, number> = {};
	const tomorrow = () => new Date().setHours(8, 41, 0, 0) + 24 * 3_600_000;
	/** In the app, `Maintenance.kt` decides this. */
	const attend = () =>
		window.car?.receiveAttention({
			dots: simBad(name).filter((id) => !(id in snoozed)),
			snoozed: { ...snoozed }
		});
	const log = (call: string) => () => console.info(`CarNative.${call}()`);
	window.CarNative = {
		ready() {
			if (paused !== undefined)
				for (let ago = Math.min(40, past); ago > 0; ago--)
					window.car?.receive({ ...scene(held! - ago, paused - ago * 1000)!, settings });
			send();
			const running = scene(0, Date.now())?.trip !== undefined;
			window.car?.receiveTrips(
				query.get('trips') === 'none' || name === 'fresh' ? [] : simTrips(Date.now(), running, name)
			);
			const crm = simCrm(name, Date.now());
			if (crm) {
				for (const id of simSnoozed(name)) snoozed[id] = tomorrow();
				attend();
				window.car?.receiveProgress(simProgress(name, Date.now()));
				window.car?.receiveCrm(crm);
			}
			if (query.get('info') !== 'none') window.car?.receiveSignalInfo(simInfo);
			setInterval(send, held === undefined ? 200 : 1000);
		},
		connect: log('connect'),
		reconnect() {
			console.info('CarNative.reconnect()');
			if (Date.now() - tapped > 6000) tapped = Date.now();
		},
		disconnect: log('disconnect'),
		openBluetoothSettings: log('openBluetoothSettings'),
		setKeepScreenOn: (on) => console.info(`CarNative.setKeepScreenOn(${on})`),
		saveSetting(name, on) {
			settings[name] = on;
			console.info(`CarNative.saveSetting(${name}, ${on})`);
		},
		saveAdapterName(name) {
			settings.adapterName = name;
			console.info(`CarNative.saveAdapterName(${name})`);
		},
		settingsOpen(open) {
			settingsOpen = open;
			setTimeout(send);
			console.info(`CarNative.settingsOpen(${open})`);
		},
		saveProgress: (id, progress) => console.info(`CarNative.saveProgress(${id}, ${progress})`),
		historyOpen(open) {
			console.info(`CarNative.historyOpen(${open})`);
			if (open) setTimeout(() => window.car?.receiveHistory(simHistory(name, Date.now())), 60);
		},
		healthOpen(open) {
			console.info(`CarNative.healthOpen(${open})`);
			if (open) setTimeout(() => window.car?.receiveHealth(simHealth(name, Date.now())), 60);
		},
		snooze(id) {
			snoozed[id] = tomorrow();
			attend();
		},
		unsnooze(id) {
			delete snoozed[id];
			attend();
		},
		fixIconDot: log('fixIconDot'),
		readingsOpen(open) {
			console.info(`CarNative.readingsOpen(${open})`);
			readingsOpen = open;
			setTimeout(send);
		},
		showing: (wishes) => console.info(`CarNative.showing(${wishes})`),
		discovery(action, json) {
			console.info(`CarNative.discovery(${action}, ${json})`);
			discovery.act(action, json);
			setTimeout(send);
		},
		sendNow: log('sendNow'),
		fixAutoStart: log('fixAutoStart'),
		fixLocation: log('fixLocation'),
		openDirections: log('openDirections'),
		openMapCredit: log('openMapCredit'),
		openLink: (address) => console.info(`CarNative.openLink(${address})`),
		openLog: log('openLog')
	};
	if (held !== undefined) return;

	const picker = document.createElement('select');
	picker.append(...Object.keys(scenes).map((key) => new Option(key, key, false, key === name)));
	picker.style.cssText = 'position:fixed;top:12px;left:50%;translate:-50%;z-index:1;opacity:.6';
	picker.onchange = () => {
		query.set('scene', picker.value);
		location.search = query.toString();
	};
	document.body.append(picker);
}
