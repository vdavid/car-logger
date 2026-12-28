// Opens the built page from a subfolder, policy and all, and checks that it loads, listens, and stops drawing.
// `pnpm build` first, then `node scripts/check-build.mjs`.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const origin = 'https://appassets.androidplatform.net';
const types = {
	html: 'text/html',
	js: 'text/javascript',
	css: 'text/css',
	glb: 'model/gltf-binary'
};
const browser = await chromium.launch({
	executablePath:
		process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
});
const page = await browser.newPage({ viewport: { width: 448, height: 997 } });
const problems = [];
page.on('pageerror', (error) => problems.push(String(error)));
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
await page.route('**/*', async (route) => {
	const url = new URL(route.request().url());
	if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
	if (url.origin !== origin) {
		problems.push(`Left the APK: ${url}`);
		return route.abort();
	}
	const file = url.pathname.replace('/assets/ui/', '');
	const body = await readFile(new URL(`../dist/${file}`, import.meta.url));
	await route.fulfill({ body, contentType: types[file.split('.').pop()] });
});
await page.addInitScript(() => {
	window.calls = [];
	window.CarNative = Object.fromEntries(
		[
			'ready connect disconnect openBluetoothSettings setKeepScreenOn',
			'saveSetting settingsOpen sendNow fixAutoStart openLog'
		]
			.flatMap((names) => names.split(' '))
			.map((name) => [name, (...args) => window.calls.push([name, ...args].join(' '))])
	);
	window.contexts = 0;
	const getContext = HTMLCanvasElement.prototype.getContext;
	HTMLCanvasElement.prototype.getContext = function (type, ...args) {
		if (type.startsWith('webgl')) window.contexts++;
		return getContext.call(this, type, ...args);
	};
	window.frames3d = 0;
	const clear = WebGL2RenderingContext.prototype.clear;
	WebGL2RenderingContext.prototype.clear = function (...args) {
		window.frames3d++;
		return clear.apply(this, args);
	};
});
await page.goto(`${origin}/assets/ui/index.html`);
const send = (phase, more = {}) =>
	page.evaluate(
		([phase, more]) => {
			const now = Date.now();
			const fast = Object.entries(more).map(([key, num]) => [key, { num, ts: now, tier: 'fast' }]);
			window.car.receive({
				now,
				link: { phase, since: now },
				signals: {
					odometer_km: { num: 380123, ts: now, tier: 'once' },
					...Object.fromEntries(fast)
				},
				upload: { pending: 5 },
				app: { version: '0.4.0', built: '2026-12-28' },
				settings: { keepScreenOn: true, learnDoors: true },
				autoStart: 'no-permission'
			});
		},
		[phase, more]
	);
/** How often the 3D car is drawn in two seconds of steady driving. */
const driving = { speed_kmh: 60, rpm: 1800, hv_current_a: -30 };
const draws = async () => {
	const before = await page.evaluate(() => window.frames3d);
	for (let i = 0; i < 10; i++) {
		await send('live', driving);
		await page.waitForTimeout(200);
	}
	return (await page.evaluate(() => window.frames3d)) - before;
};
await send('bluetooth-off');
await page.waitForSelector('[data-ready=true]');
await page.getByRole('button', { name: 'Open Bluetooth settings' }).click();
await send('live');
await page.waitForTimeout(1500);
const before = await page.evaluate(() => window.frames3d);
for (let i = 0; i < 10; i++) {
	await send('live');
	await page.waitForTimeout(200);
}
const drawn = (await page.evaluate(() => window.frames3d)) - before;
if (drawn) problems.push(`${drawn} draws on a still car`);
if (!before) problems.push('Nothing was drawn');
await page.getByRole('button', { name: 'Settings' }).click();
const settings = await page.locator('dialog').innerText();
if (!settings.includes('CC BY 4.0')) problems.push('No credit in the settings');
if (!/Software\s+0\.4\.0/.test(settings)) problems.push('No version');
if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
for (const name of ['Send now', 'Allow it', 'Text log', 'Stop logging'])
	await page.getByRole('button', { name }).click();
await page.getByRole('switch', { name: 'Keep the screen on' }).click();
// Back goes from the Software page to the settings, and from there out. Android hears of neither step but the last.
const dialogs = page.locator('dialog');
const back = () => page.evaluate(() => window.car.back());
for (const leave of [back, () => page.getByRole('button', { name: 'Back' }).click()]) {
	await page.getByRole('button', { name: 'Software' }).click();
	const software = await dialogs.last().innerText();
	for (const text of ['0.4.0', 'Built 2026-12-28', 'What’s new', 'behind the cog', '0.3.2'])
		if (!software.includes(text)) problems.push(`Not on the Software page: ${text}`);
	await leave();
	await page.waitForTimeout(100);
	if ((await dialogs.count()) !== 1)
		problems.push('Back doesn’t lead from Software to the settings');
}
await back();
if (await dialogs.count()) problems.push('Back leaves the settings open');
const calls = await page.evaluate(() => window.calls.join(', '));

// The screens: Drive comes by itself, flows run at 30 frames a second, and nothing else draws.
const open = async (name) => {
	await page.locator('nav').getByRole('button', { name }).click();
	await send('live', driving);
	await page.waitForTimeout(1500);
};
const expect = (what, count, least, most) => {
	console.log(`${what}: ${count} draws in two seconds`);
	if (count < least || count > most) problems.push(`${what}: ${count} draws`);
};
const hide = (hidden) =>
	page.evaluate((hidden) => {
		Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
await page.evaluate(() => window.car.receiveTrips([]));
await send('live', driving);
if (!(await page.locator('nav [aria-current]').innerText()).includes('Drive'))
	problems.push('Setting off doesn’t open Drive');
await page.waitForTimeout(1500);
expect('Drive', await draws(), 0, 0);
await open('Energy');
expect('Energy', await draws(), 20, 75);
await hide(true);
expect('Energy, hidden', await draws(), 0, 0);
await hide(false);
await open('Trips');
expect('Trips', await draws(), 0, 0);
await page.emulateMedia({ reducedMotion: 'reduce' });
await open('Energy');
expect('Energy, reduced motion', await draws(), 0, 1);
const contexts = await page.evaluate(() => window.contexts);
if (contexts !== 1) problems.push(`${contexts} WebGL contexts`);
const expected =
	'ready, setKeepScreenOn false, settingsOpen false, openBluetoothSettings, setKeepScreenOn true, settingsOpen true, ' +
	'sendNow, fixAutoStart, openLog, disconnect, saveSetting keepScreenOn false, settingsOpen false';
if (calls !== expected) problems.push(`Called: ${calls}`);
await browser.close();
console.log(problems.length ? problems.join('\n') : 'The build works.');
process.exitCode = problems.length ? 1 : 0;
