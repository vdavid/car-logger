/** Dev only: plays the Android half. `?scene=city`, and `&t=8` to hold it still at eight seconds in. */
import { scenes } from './scenes';

export function install() {
	const query = new URLSearchParams(location.search);
	const name = query.get('scene') ?? 'real-parked';
	const scene = scenes[name] ?? scenes['real-parked'];
	const held = query.has('t') ? Number(query.get('t')) : undefined;
	const start = Date.now();
	const send = () => {
		const now = Date.now();
		if (held !== undefined && name === 'link-lost') {
			const before = scene(0, now - held * 1000);
			if (before) window.car?.receive(before);
		}
		const state = scene(held ?? (now - start) / 1000, now);
		if (state) window.car?.receive(state);
	};
	const log = (call: string) => () => console.info(`CarNative.${call}()`);
	window.CarNative = {
		ready() {
			send();
			setInterval(send, held === undefined ? 200 : 1000);
		},
		connect: log('connect'),
		disconnect: log('disconnect'),
		openBluetoothSettings: log('openBluetoothSettings'),
		setKeepScreenOn: (on) => console.info(`CarNative.setKeepScreenOn(${on})`)
	};
	if (held !== undefined) return;

	const picker = document.createElement('select');
	picker.append(...Object.keys(scenes).map((key) => new Option(key, key, false, key === name)));
	picker.style.cssText = 'position:fixed;top:12px;left:50%;translate:-50%;z-index:1;opacity:.6';
	picker.onchange = () => (location.search = `?scene=${picker.value}`);
	document.body.append(picker);
}
