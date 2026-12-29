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
/** One gray dot. The real tile server is only ever asked by the phone. */
const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==',
	'base64'
);
let tiles = 0;
await page.route('**/*', async (route) => {
	const url = new URL(route.request().url());
	if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
	if (url.origin !== origin) {
		problems.push(`Left the APK: ${url}`);
		return route.abort();
	}
	const file = url.pathname.replace('/assets/ui/', '');
	if (/^\/assets\/ui\/tiles\/16\/\d+\/\d+\.png$/.test(url.pathname)) {
		tiles++;
		return route.fulfill({ body: png, contentType: 'image/png' });
	}
	const body = await readFile(new URL(`../dist/${file}`, import.meta.url));
	await route.fulfill({ body, contentType: types[file.split('.').pop()] });
});
await page.addInitScript(() => {
	window.calls = [];
	window.CarNative = Object.fromEntries(
		[
			'ready connect disconnect openBluetoothSettings setKeepScreenOn',
			'saveSetting settingsOpen readingsOpen sendNow fixAutoStart openLog',
			'fixLocation openDirections openMapCredit snooze unsnooze fixIconDot'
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
const send = (phase, more = {}, parked = undefined) =>
	page.evaluate(
		([phase, more, parked]) => {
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
				autoStart: 'no-permission',
				location: 'off',
				parked
			});
		},
		[phase, more, parked]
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
// Without the car: a map of a few tiles, its credit, and the way there.
await send(
	'stopped',
	{},
	{ at: Date.now() - 3_600_000, spot: { lat: 51.508, lon: -0.1281, radiusM: 10 } }
);
await page.getByText('Parked 1 h ago').waitFor();
await page.getByRole('button', { name: 'Walking directions' }).click();
await page.getByRole('button', { name: '© OpenStreetMap contributors' }).click();
await page.getByRole('button', { name: 'Look for the car' }).click();
if (tiles < 1 || tiles > 6) problems.push(`${tiles} map tiles`);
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
if (!/Software\s+0\.4\.0/.test(settings)) problems.push('No version');
if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
for (const name of ['Send now', 'Allow it', 'Turn it on', 'Text log', 'Stop logging'])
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
// CC BY asks for the 3D car's credit, and most of the others for their license's text.
await page.getByRole('button', { name: 'Acknowledgements' }).click();
const thanks = await dialogs.last().innerText();
for (const text of ['Nieve5677', 'CC BY 4.0', 'Tabler Icons', 'Pictogrammers', 'OBDb'])
	if (!thanks.includes(text)) problems.push(`Not in the acknowledgements: ${text}`);
await page.getByRole('button', { name: 'SIL Open Font License' }).click();
if (!(await dialogs.last().innerText()).includes('PERMISSION & CONDITIONS'))
	problems.push('No license text in the acknowledgements');
await back();
await page.waitForTimeout(100);
if ((await dialogs.count()) !== 1)
	problems.push('Back doesn’t lead from the acknowledgements to the settings');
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

// A connected CRM: nothing about it shows before it's there, and a comment is only ever text.
const has = (text) => page.getByText(text).count();
if (await page.getByRole('button', { name: 'Fuel', exact: true }).count())
	problems.push('A fuel view without a CRM');
await page.evaluate(() =>
	window.car.receiveCrm({
		fetchedAt: Date.now(),
		car: {
			generated_at: new Date().toISOString(),
			maintenance: [{ name: 'oil change', state: 'soon', tone: 'warn', next: { km_left: 500 } }],
			service: [
				{
					on: '2026-01-02',
					category: 'service/wash',
					comment: '<img src=x onerror=alert(1)> see [the bill](https://example.com)'
				}
			],
			fuelings: [{ on: '2026-01-02', liters: 30, currency: 'SEK' }],
			summary: { consumption: 5, per_km: [], categories: [], years: [] }
		}
	})
);
if (await page.getByRole('button', { name: 'Fuel', exact: true }).count())
	problems.push('On the road, Trips asks for a tap');
await page.locator('nav').getByRole('button', { name: 'Service' }).click();
if (!(await has('500 km left'))) problems.push('What’s due is missing');
if (!(await has('<img src=x onerror=alert(1)> see the bill')))
	problems.push('A comment isn’t text');
await page.evaluate(() =>
	window.car.receiveCrm({ fetchedAt: 1, car: { service: 'odd', summary: 3 } })
);
if (await has('Service log')) problems.push('An odd answer shows something');

// Snoozing: the phone decides about the dots, and the buttons are there only while parked.
const sleepy = (attention) =>
	page.evaluate(
		([attention]) => {
			window.car.receiveAttention(attention);
			window.car.receiveCrm({
				fetchedAt: Date.now(),
				car: { maintenance: [{ id: '7', name: 'inspection', state: 'overdue', tone: 'bad' }] }
			});
		},
		[attention]
	);
await sleepy({ dots: ['7'], snoozed: {} });
if (!(await page.locator('nav i').count())) problems.push('No dot on Service');
if (
	!(await page.evaluate(
		() => document.fonts.check("17px 'Hanken Grotesk'") && document.fonts.size > 0
	))
)
	problems.push('The font didn’t load');
if (await page.getByRole('button', { name: 'Snooze' }).count())
	problems.push('On the road, maintenance asks for a tap');
await send('adapter-only');
await page.getByRole('button', { name: 'Snooze' }).click();
await sleepy({ dots: [], snoozed: { 7: Date.now() + 60_000 } });
if (await page.locator('nav i').count()) problems.push('A snoozed task keeps its dot');
await page.getByRole('button', { name: 'Undo' }).click();
const naps = await page.evaluate(() =>
	window.calls.filter((call) => /snooze/.test(call)).join(', ')
);
if (naps !== 'snooze 7, unsnooze 7') problems.push(`Snoozing called: ${naps}`);
await page.locator('nav').getByRole('button', { name: 'Trips' }).click();
await page.evaluate(() => window.car.openService());
if (!(await page.locator('nav [aria-current]').innerText()).includes('Service'))
	problems.push('The notification doesn’t lead to Service');
await send('live', driving);

// The cost per km opens a page with its parts, and Back closes it.
await send('adapter-only');
await page.evaluate(() =>
	window.car.receiveCrm({
		fetchedAt: Date.now(),
		car: {
			service: [{ on: '2026-01-02', category: 'service/tires', cost: 400, currency: 'SEK' }],
			fuelings: [{ on: '2026-01-02', liters: 30, total: 600, currency: 'SEK' }],
			summary: {
				per_km: [{ currency: 'SEK', total: 2, fuel: 1.2 }],
				categories: [
					{ category: 'fuel', amount: 600, currency: 'SEK' },
					{ category: 'service/tires', amount: 400, currency: 'SEK' }
				],
				years: [{ year: '2026', km: 500, costs: [{ currency: 'SEK', total: 1000, fuel: 600 }] }]
			}
		}
	})
);
await page.locator('nav').getByRole('button', { name: 'Trips' }).click();
await page.getByRole('button', { name: 'Fuel', exact: true }).click();
await page.getByRole('button', { name: 'Cost per km' }).click();
await page.getByRole('button', { name: 'Tires' }).click();
if (!(await has('0.80 kr')) || !(await has('since 2026')))
	problems.push('The cost per km has no parts');
await page.evaluate(() => window.car.back());
await page.waitForTimeout(100);
if (await page.locator('dialog').count()) problems.push('Back leaves the cost per km open');
await send('live', driving);

// All readings: only once the phone said what the signals are, only while parked, and Back closes it.
const all = page.getByRole('button', { name: 'All readings' });
await page.evaluate(() =>
	window.car.receiveSignalInfo({
		rpm: { name: 'Engine speed', unit: 'rpm', group: 'Engine', request: '7E0 010C' },
		raw_7e0_2101: { name: 'Overview', group: 'Engine', request: '7E0 2101', raw: true }
	})
);
if (await all.count()) problems.push('On the road, Service asks for a tap');
await send('adapter-only', { rpm: 0 });
await page.locator('nav').getByRole('button', { name: 'Service' }).click();
await all.click();
await page.getByRole('button', { name: 'Engine speed' }).click();
if (!(await has('7E0 010C'))) problems.push('A reading doesn’t say where it’s from');
await page.evaluate(() => window.car.back());
await page.waitForTimeout(100);
if (await page.locator('dialog').count()) problems.push('Back leaves All readings open');
const readingCalls = await page.evaluate(() =>
	window.calls.filter((call) => call.startsWith('readingsOpen')).join(', ')
);
if (readingCalls !== 'readingsOpen true, readingsOpen false')
	problems.push(`All readings called: ${readingCalls}`);
await send('live', driving);

await page.emulateMedia({ reducedMotion: 'reduce' });
await open('Energy');
expect('Energy, reduced motion', await draws(), 0, 1);
const contexts = await page.evaluate(() => window.contexts);
if (contexts !== 1) problems.push(`${contexts} WebGL contexts`);
const expected =
	'ready, setKeepScreenOn false, settingsOpen false, openDirections, openMapCredit, connect, openBluetoothSettings, setKeepScreenOn true, settingsOpen true, ' +
	'sendNow, fixAutoStart, fixLocation, openLog, disconnect, saveSetting keepScreenOn false, settingsOpen false';
if (calls !== expected) problems.push(`Called: ${calls}`);
await browser.close();
console.log(problems.length ? problems.join('\n') : 'The build works.');
process.exitCode = problems.length ? 1 : 0;
