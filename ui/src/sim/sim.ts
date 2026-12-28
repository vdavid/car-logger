/**
 * Dev only: plays the Android half. `?scene=city`, `&t=8` to hold it still at eight seconds in, `&screen=energy` to open a
 * screen and stay there, and `&trips=none` for a phone without any.
 */
import type { CarState } from '../bridge';
import { simCrm } from './crm';
import { scenes, simTrips } from './scenes';

export function install() {
	const query = new URLSearchParams(location.search);
	const name = query.get('scene') ?? 'real-parked';
	const scene = scenes[name] ?? scenes['real-parked'];
	const held = query.has('t') ? Number(query.get('t')) : undefined;
	const start = Date.now();
	const settings: CarState['settings'] = { keepScreenOn: true, learnDoors: true };
	const send = () => {
		const now = Date.now();
		if (held !== undefined && name === 'link-lost') {
			const before = scene(0, now - held * 1000);
			if (before) window.car?.receive(before);
		}
		const state = scene(held ?? (now - start) / 1000, now);
		if (state) window.car?.receive({ ...state, settings: { ...settings } });
	};
	const log = (call: string) => () => console.info(`CarNative.${call}()`);
	window.CarNative = {
		ready() {
			send();
			const running = scene(0, Date.now())?.trip !== undefined;
			window.car?.receiveTrips(
				query.get('trips') === 'none' || name === 'fresh' ? [] : simTrips(Date.now(), running)
			);
			const crm = simCrm(name, Date.now());
			if (crm) window.car?.receiveCrm(crm);
			setInterval(send, held === undefined ? 200 : 1000);
		},
		connect: log('connect'),
		disconnect: log('disconnect'),
		openBluetoothSettings: log('openBluetoothSettings'),
		setKeepScreenOn: (on) => console.info(`CarNative.setKeepScreenOn(${on})`),
		saveSetting(name, on) {
			settings[name] = on;
			console.info(`CarNative.saveSetting(${name}, ${on})`);
		},
		settingsOpen: (open) => console.info(`CarNative.settingsOpen(${open})`),
		sendNow: log('sendNow'),
		fixAutoStart: log('fixAutoStart'),
		fixLocation: log('fixLocation'),
		openDirections: log('openDirections'),
		openMapCredit: log('openMapCredit'),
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
