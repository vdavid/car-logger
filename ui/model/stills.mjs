/**
 * Renders stills of the model in a headless browser, to look at after a build:
 *
 *   node stills.mjs [<another.glb>]    # screenshots/: each part open, all open, and closed (beside the other file, if given)
 *
 * `stills(shots, outdir)` takes others: `{ name, file, beside?, from: [x,y,z], at?, fov?, open?: { node: 0..1 }, only?,
 * hide?, paint?: { pattern: color }, seats?: { '2l': { fold: 0..1, slide: meters } }, extra?: <a .glb to put into the car>, cut?: <no
 * walls above this height>, show?: [workshop groups], off?: [nodes to take off], shift?: { node: 0..1 along its `out` },
 * names?: { node: words beside it }, sheet?: [views side by side] }`.
 */
import { createServer } from 'node:http';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const three = dirname(dirname(createRequire(import.meta.url).resolve('three')));
const cache = join(homedir(), 'Library/Caches/ms-playwright');

export function browserPath() {
	const newest = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1);
	const folder = join(cache, newest);
	const inner = readdirSync(folder).find((d) => d.startsWith('chrome'));
	const file = readdirSync(join(folder, inner)).find((f) => /^(chrome-)?headless[-_]shell$/.test(f));
	return join(folder, inner, file);
}

const page = `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<style>body{margin:0}</style><canvas id=c></canvas><script type="module">
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const renderer = new T.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = T.ACESFilmicToneMapping;
const environment = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const std = (color, roughness, metalness = 0, more = {}) => new T.MeshStandardMaterial({ color, roughness, metalness, ...more });
const see = (color, opacity) => std(color, 0.05, 0, { transparent: true, opacity, depthWrite: false });
const looks = [
	[/^glass-rear/, see('#050506', 0.7)], [/^glass/, see('#31404a', 0.3)], [/^lens-red/, see('#b3202a', 0.72)], [/^lens/, see('#ffffff', 0.18)],
	[/^lights-front/, std('#f2f4f7', 0.25)], [/^lights-rear/, std('#b3202a', 0.25)],
	[/^body/, new T.MeshPhysicalMaterial({ color: '#5c6672', metalness: 0.2, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 })],
	[/^(rim|chrome)/, std('#b9bcc2', 0.3, 0.8)], [/^(alloy|brake|bezel)/, std('#5e5c5a', 0.45, 0.6)], [/^badge/, std('#2f6fc4', 0.3, 0.5)],
	[/^cargo/, std('#e08a2c', 0.7)], [/^lining/, std('#5a544d', 1)], [/^interior/, std('#4a4540', 1)], [/^tire/, std('#141414', 0.95)], [/^/, std('#1b1b1c', 0.75)]
];
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const files = {};
/** Folds and slides the seats, as the app does. */
const pose = (car, seats) => {
	for (const [name, { fold = 0, slide = 0 }] of Object.entries(seats)) {
		const seat = car.getObjectByName('seat-' + name);
		if (!seat) continue;
		seat.position.z += Math.min(slide, seat.userData.slide ?? 0);
		seat.traverse((node) => {
			const { hinge, openAngle, move } = node.userData;
			if (hinge) node.quaternion.setFromAxisAngle(new T.Vector3(...hinge), openAngle * fold);
			if (move) node.position.addScaledVector(new T.Vector3(...move), fold);
		});
	}
};
const names = [];
const draw = async ({ show = [], off = [], names: called = {}, shift = {}, bright = 1, file, extra, seats, cut, from, at = [0, 0.75, 0], fov = 28, open = {}, only, hide, paint = {}, width = 1100, height = 700 }) => {
	files[file] ??= await loader.loadAsync('/file?' + encodeURIComponent(file));
	const car = files[file].scene.clone();
	const scene = new T.Scene();
	scene.background = new T.Color('#d8dbe0');
	scene.environment = environment;
	scene.add(car);
	if (seats) pose(car, seats);
	// The workshop's groups are out until asked for, and then what they stand in for goes.
	const ours = new Set();
	car.traverse((node) => {
		if (!node.userData.workshop) return;
		node.visible = show.includes(node.name);
		if (node.visible) for (const name of node.userData.replaces ?? []) off = [...off, name];
		node.traverse((one) => ours.add(one));
	});
	for (const name of off) if (car.getObjectByName(name)) car.getObjectByName(name).visible = false;
	for (const [name, t] of Object.entries(shift)) {
		const node = car.getObjectByName(name);
		if (node.userData.out) node.position.addScaledVector(new T.Vector3(...node.userData.out), t);
	}
	const gone = new Set(off);
	if (extra) {
		files[extra] ??= await loader.loadAsync('/file?' + encodeURIComponent(extra));
		car.add(files[extra].scene.clone());
	}
	renderer.localClippingEnabled = !!cut;
	const planes = cut ? [new T.Plane(new T.Vector3(0, -1, 0), cut)] : [];
	car.traverse((node) => {
		const { hinge, openAngle } = node.userData;
		if (hinge && open[node.name]) node.quaternion.setFromAxisAngle(new T.Vector3(...hinge), openAngle * open[node.name]);
		if (!node.isMesh || ours.has(node)) return;
		if (gone.has(node.name)) return;
		node.material = looks.find(([name]) => name.test(node.name))[1].clone();
		if (!/^(interior-(row|seat|back|headrest)|cargo)/.test(node.name)) node.material.clippingPlanes = planes;
		for (const [name, color] of Object.entries(paint)) if (new RegExp(name).test(node.name)) node.material = std(color, 0.6);
		if (/winter|^(lamp|person|edge)/.test(node.name) || (only && !new RegExp(only).test(node.name)) || (hide && new RegExp(hide).test(node.name))) node.visible = false;
	});
	const camera = new T.PerspectiveCamera(fov, width / height, 0.05, 60);
	camera.position.set(...from);
	camera.lookAt(...at);
	renderer.setSize(width, height);
	scene.environmentIntensity = bright;
	renderer.render(scene, camera);
	names.length = 0;
	for (const [name, text] of Object.entries(called)) {
		const spot = car.getObjectByName(name).getWorldPosition(new T.Vector3()).project(camera);
		names.push([text, ((spot.x + 1) / 2) * width, ((1 - spot.y) / 2) * height]);
	}
};
/** Words beside their places, each in a row of its own, so none lies on another. */
const write = (pen, x, width) => {
	pen.font = '600 17px system-ui';
	const sides = [names.filter(([, at]) => at < width / 2), names.filter(([, at]) => at >= width / 2)];
	sides.forEach((list, right) => list.sort((a, b) => a[2] - b[2]).reduce((last, [text, at, y]) => {
		const row = Math.max(y, last + 24);
		const from = right ? x + width - 12 - pen.measureText(text).width : x + 12;
		pen.strokeStyle = pen.fillStyle = '#111';
		pen.beginPath();
		pen.moveTo(right ? from - 5 : from + pen.measureText(text).width + 5, row - 6);
		pen.lineTo(x + at, y);
		pen.stroke();
		pen.beginPath();
		pen.arc(x + at, y, 4, 0, 7);
		pen.fill();
		pen.lineWidth = 4;
		pen.strokeStyle = '#fff';
		pen.strokeText(text, from, row);
		pen.lineWidth = 1.5;
		pen.fillText(text, from, row);
		return row;
	}, 0));
};
window.shoot = async ({ beside, sheet: views, ...shot }) => {
	// Several views of the same thing, side by side.
	if (views) {
		const wide = views.reduce((sum, { width = 1100 }) => sum + width, 0);
		const sheet = new OffscreenCanvas(wide, Math.max(...views.map(({ height = 700 }) => height)));
		let x = 0;
		for (const view of views) {
			await draw({ ...shot, ...view });
			sheet.getContext('2d').drawImage(renderer.domElement, x, 0);
			write(sheet.getContext('2d'), x, view.width ?? 1100);
			x += view.width ?? 1100;
		}
		const bytes = new Uint8Array(await (await sheet.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer());
		return bytes.toBase64();
	}
	const { width = 1100, height = 700 } = shot;
	const sheet = new OffscreenCanvas(width * (beside ? 2 : 1), height);
	for (const [k, file] of [shot.file, beside].filter(Boolean).entries()) {
		await draw({ ...shot, file });
		sheet.getContext('2d').drawImage(renderer.domElement, k * width, 0);
		write(sheet.getContext('2d'), k * width, width);
	}
	const bytes = new Uint8Array(await (await sheet.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer());
	return bytes.toBase64();
};
window.ready = true;
</script>`;

export async function stills(shots, outdir) {
	mkdirSync(outdir, { recursive: true });
	const allowed = new Set(shots.flatMap((s) => [s.file, s.beside, s.extra]));
	const server = createServer((request, response) => {
		const [path, query = ''] = request.url.split('?');
		if (path === '/') return response.setHeader('content-type', 'text/html').end(page);
		const file = decodeURIComponent(query);
		try {
			if (path === '/file' && allowed.has(file)) return response.end(readFileSync(file));
			if (/^\/three\/[\w./-]+\.js$/.test(path) && !path.includes('..')) {
				response.setHeader('content-type', 'text/javascript');
				return response.end(readFileSync(join(three, path.slice('/three/'.length))));
			}
		} catch {}
		response.writeHead(404).end();
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
	try {
		const tab = await browser.newPage();
		tab.on('console', (m) => m.type() === 'error' && console.error(m.text()));
		tab.on('pageerror', (e) => console.error(e));
		await tab.goto(`http://127.0.0.1:${server.address().port}/`);
		await tab.waitForFunction('window.ready');
		for (const shot of shots) {
			const data = await tab.evaluate((s) => window.shoot(s), shot);
			writeFileSync(join(outdir, `${shot.name}.webp`), Buffer.from(data, 'base64'));
		}
	} finally {
		await browser.close();
		server.close();
	}
}

if (import.meta.filename === process.argv[1]) {
	const file = join(import.meta.dirname, 'prius-plus.glb');
	const beside = process.argv[2];
	const open = (...names) => Object.fromEntries(names.map((name) => [name, 1]));
	const all = open('door-fl', 'door-fr', 'door-rl', 'door-rr', 'tailgate', 'hood');
	const shots = [
		{ name: 'closed-left', from: [10, 1.3, 0], beside },
		{ name: 'closed-right', from: [-10, 1.3, 0], beside },
		{ name: 'closed-front', from: [2, 1.6, 8], beside },
		{ name: 'closed-rear', from: [-2, 1.6, -8], beside },
		{ name: 'door-fl', from: [5.5, 1.7, -2.6], at: [0.5, 0.8, 0.2], open: open('door-fl') },
		{ name: 'door-fr', from: [-5, 1.7, 3.6], at: [-0.5, 0.8, 0.2], open: open('door-fr') },
		{ name: 'door-rl', from: [4.8, 1.7, -4], at: [0.5, 0.8, -0.4], open: open('door-rl') },
		{ name: 'door-rr', from: [-6, 1.7, -2], at: [-0.5, 0.8, -0.4], open: open('door-rr') },
		{ name: 'tailgate', from: [1.8, 1.5, -6.6], at: [0, 1, -1.2], open: open('tailgate') },
		{ name: 'hood', from: [2.6, 2.4, 6], at: [0, 0.8, 1], open: open('hood') },
		{ name: 'all-front', from: [4, 2.6, 8.4], open: all },
		{ name: 'all-rear', from: [-4, 2.6, -8.4], open: all },
		{ name: 'all-above', from: [0.01, 12, 0], open: all }
	];
	await stills(shots.map((shot) => ({ file, ...shot })), join(import.meta.dirname, 'screenshots'));
}
