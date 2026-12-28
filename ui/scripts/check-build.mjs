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
		['ready', 'connect', 'disconnect', 'openBluetoothSettings', 'setKeepScreenOn'].map((name) => [
			name,
			(...args) => window.calls.push([name, ...args].join(' '))
		])
	);
	window.frames3d = 0;
	const clear = WebGL2RenderingContext.prototype.clear;
	WebGL2RenderingContext.prototype.clear = function (...args) {
		window.frames3d++;
		return clear.apply(this, args);
	};
});
await page.goto(`${origin}/assets/ui/index.html`);
const send = (phase) =>
	page.evaluate((phase) => {
		const now = Date.now();
		window.car.receive({
			now,
			link: { phase, since: now },
			signals: { odometer_km: { num: 380123, ts: now, tier: 'once' } },
			upload: { pending: 0 }
		});
	}, phase);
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
await page.getByRole('button', { name: 'About' }).click();
const about = await page.locator('dialog').innerText();
if (!about.includes('CC BY 4.0')) problems.push('No credit in the info panel');
await page.getByRole('button', { name: 'Stop logging' }).click();
if (process.argv[2]) {
	await page.getByRole('button', { name: 'About' }).click();
	await page.screenshot({ path: process.argv[2] });
}
const calls = await page.evaluate(() => window.calls.join(', '));
const expected =
	'ready, setKeepScreenOn false, openBluetoothSettings, setKeepScreenOn true, disconnect';
if (calls !== expected) problems.push(`Called: ${calls}`);
await browser.close();
console.log(problems.length ? problems.join('\n') : 'The build works.');
process.exitCode = problems.length ? 1 : 0;
