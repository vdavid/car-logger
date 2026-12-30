/**
 * Draws battery.glb in a headless browser the way the app loads it, and checks its nodes:
 *
 *   node stills.mjs [<folder>]    # default ../screenshots/battery; look at them after a build
 *
 * A shot: `{ name, from, at?, fov?, hide?: [nodes], fade?: { node: opacity }, apart?: 0..1 (or { node: 0..1 }) along each part's `out`,
 * color?: { node: color }, plug?: 0..1, width?, height? }`. Places are the file's own, in meters.
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { browserPath } from '../stills.mjs';

const three = dirname(dirname(createRequire(import.meta.url).resolve('three')));

const page = `<!doctype html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<style>body{margin:0}</style><canvas id=c></canvas><script type="module">
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const renderer = new T.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.setPixelRatio(2);
const environment = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const file = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/battery.glb');
window.nodes = () => {
	const found = {};
	let triangles = 0, draws = 0;
	file.scene.traverse((node) => {
		if (node.isMesh) (triangles += node.geometry.index.count / 3), draws++;
		if (node.name) found[node.name] = { mesh: !!node.isMesh, extras: node.userData, at: node.getWorldPosition(new T.Vector3()).toArray() };
	});
	const size = new T.Box3().setFromObject(file.scene).getSize(new T.Vector3()).toArray();
	return { found, triangles, draws, size };
};
window.shoot = ({ from, at = [0, 0.16, 0], fov = 26, hide = [], fade = {}, apart = 0, color = {}, plug = 0, width = 1100, height = 700 }) => {
	const pack = file.scene.clone();
	const scene = new T.Scene();
	scene.background = new T.Color('#0b0d10');
	scene.environment = environment;
	scene.environmentIntensity = 0.75;
	const key = new T.DirectionalLight('#ffffff', 1.6);
	key.position.set(1.5, 3, 2);
	scene.add(pack, key);
	for (const name of hide) pack.getObjectByName(name).visible = false;
	pack.traverse((node) => {
		const t = typeof apart === 'number' ? apart : (apart[node.name] ?? 0);
		if (node.userData.out && t) node.position.addScaledVector(new T.Vector3(...node.userData.out), t);
	});
	const each = (name, change) => pack.getObjectByName(name).traverse((node) => node.isMesh && change((node.material = node.material.clone())));
	for (const [name, opacity] of Object.entries(fade)) each(name, (m) => Object.assign(m, { transparent: true, opacity, depthWrite: false }));
	for (const [name, value] of Object.entries(color)) each(name, (m) => (m.color.set(value), (m.metalness = 0.2)));
	const handle = pack.getObjectByName('service-plug-handle');
	handle.quaternion.setFromAxisAngle(new T.Vector3(...handle.userData.hinge), handle.userData.openAngle * plug);
	const camera = new T.PerspectiveCamera(fov, width / height, 0.05, 20);
	camera.position.set(...from);
	camera.lookAt(...at);
	renderer.setSize(width, height);
	renderer.render(scene, camera);
	return c.toDataURL('image/png').split(',')[1];
};
window.ready = true;
</script>`;

export async function stills(shots, outdir, file = join(import.meta.dirname, 'battery.glb')) {
	mkdirSync(outdir, { recursive: true });
	const server = createServer((request, response) => {
		const path = request.url.split('?')[0];
		if (path === '/') return response.setHeader('content-type', 'text/html').end(page);
		if (path === '/battery.glb') return response.end(readFileSync(file));
		if (/^\/three\/[\w./-]+\.js$/.test(path) && !path.includes('..')) {
			response.setHeader('content-type', 'text/javascript');
			return response.end(readFileSync(join(three, path.slice('/three/'.length))));
		}
		response.writeHead(404).end();
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
	try {
		const tab = await browser.newPage();
		tab.on('pageerror', (e) => console.error(e));
		tab.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && console.error(m.text()));
		await tab.goto(`http://127.0.0.1:${server.address().port}/`);
		await tab.waitForFunction('window.ready');
		for (const { name, ...shot } of shots) writeFileSync(join(outdir, `${name}.png`), Buffer.from(await tab.evaluate((s) => window.shoot(s), shot), 'base64'));
		return await tab.evaluate(() => window.nodes());
	} finally {
		await browser.close();
		server.close();
	}
}

/** Every cell in the color of a made-up voltage, to see that each takes its own. */
export const cellColors = () =>
	Object.fromEntries(
		Array.from({ length: 56 }, (_, i) => [`cell-${Math.floor(i / 7) + 1}-${(i % 7) + 1}`, `hsl(${Math.round(8 + (i * 137) % 150)}, 70%, 50%)`])
	);

const shell = ['case-top', 'case-front', 'case-sides'];
const threeQuarter = [1.35, 0.95, 1.35];
export const SHOTS = [
	{ name: 'closed', from: threeQuarter },
	{ name: 'closed-rear', from: [1.3, 0.95, -1.45] },
	{ name: 'closed-right', from: [-1.35, 0.95, 1.35] },
	{ name: 'open', from: threeQuarter, hide: shell },
	{ name: 'open-cells', from: threeQuarter, hide: [...shell, 'air-channels', 'busbars', 'wiring'] },
	{ name: 'colored', from: threeQuarter, hide: [...shell, 'air-channels', 'busbars', 'wiring'], color: cellColors() },
	{ name: 'faded', from: threeQuarter, fade: { case: 0.14 }, color: cellColors(), hide: ['air-channels'] },
	{ name: 'exploded', from: [2.1, 1.25, 1.9], at: [0, 0.22, 0], apart: 1 },
	{ name: 'side', from: [4, 0.17, 0], fov: 13 },
	{ name: 'top', from: [0.001, 4, 0], fov: 13 },
	{ name: 'rear', from: [0.5, 0.45, -1.1], at: [0, 0.16, -0.35], hide: ['ducts'] },
	{ name: 'nose', from: [0.55, 0.55, 0.95], at: [0, 0.13, 0.3], hide: shell },
	{ name: 'plug-up', from: [-0.55, 0.6, 0.95], at: [0, 0.18, 0.25], plug: 1 },
	{ name: 'phone', from: [1.75, 1.2, 1.75], fov: 24, width: 412, height: 380 }
];

if (import.meta.filename === process.argv[1]) {
	const outdir = resolve(process.argv[2] ?? join(import.meta.dirname, '../screenshots/battery'));
	const { found, triangles, draws, size } = await stills(SHOTS, outdir);
	console.log(`${triangles} triangles in ${draws} draws, ${size.map((v) => Math.round(v * 1000)).join(' x ')} mm (across, up, along). Pictures: ${outdir}`);
	console.log(Object.keys(found).filter((name) => !/^(cell|spacers)-/.test(name)).join(' '));
}
