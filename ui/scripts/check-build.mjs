// Opens the built page from a subfolder, policy and all, and checks that it loads, listens, and stops drawing.
// `pnpm build` first, then `node scripts/check-build.mjs`.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const origin = 'https://appassets.androidplatform.net';
const types = {
	html: 'text/html',
	js: 'text/javascript',
	css: 'text/css',
	glb: 'model/gltf-binary',
	// The detailed car, if this build has it.
	pack: 'application/octet-stream'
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
			'ready connect reconnect disconnect openBluetoothSettings setKeepScreenOn',
			'saveSetting settingsOpen readingsOpen historyOpen healthOpen sendNow fixAutoStart openLog',
			'fixLocation openDirections openMapCredit openLink snooze unsnooze fixIconDot saveProgress showing'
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
	window.framesPower = 0;
	const clearRect = CanvasRenderingContext2D.prototype.clearRect;
	CanvasRenderingContext2D.prototype.clearRect = function (...args) {
		if (this.canvas.classList.contains('power')) window.framesPower++;
		return clearRect.apply(this, args);
	};
});
await page.goto(`${origin}/assets/ui/index.html`);
/** How far the phone's clock is ahead, in milliseconds. */
let ahead = 0;
const send = (phase, more = {}, parked = undefined) =>
	page.evaluate(
		([phase, more, parked, ahead]) => {
			const now = Date.now() + ahead;
			const fast = Object.entries(more).map(([key, value]) => [
				key,
				{ [typeof value === 'number' ? 'num' : 'text']: value, ts: now, tier: 'fast' }
			]);
			window.car.receive({
				now,
				link: { phase, since: now },
				signals: {
					odometer_km: { num: 123123, ts: now, tier: 'once' },
					...Object.fromEntries(fast)
				},
				upload: { pending: 5 },
				app: { version: '0.4.0', built: '2026-12-28' },
				settings: { keepScreenOn: true, learnDoors: true, adapterName: 'VLINK' },
				autoStart: 'no-permission',
				location: 'off',
				parked
			});
		},
		[phase, more, parked, ahead]
	);
/** How often the 3D car is drawn in two seconds of steady driving. */
const driving = { speed_kmh: 60, rpm: 1800, hv_current_a: -30 };
const draws = async (more = {}, frames = 'frames3d') => {
	const before = await page.evaluate((frames) => window[frames], frames);
	for (let i = 0; i < 10; i++) {
		await send('live', { ...driving, ...more });
		await page.waitForTimeout(200);
	}
	return (await page.evaluate((frames) => window[frames], frames)) - before;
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
await page.getByRole('button', { name: 'Reconnect' }).click();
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
if (await page.getByRole('button', { name: 'Reconnect' }).count())
	problems.push('Reconnect shows while the car answers');
await page.getByRole('button', { name: 'Connected' }).click();
const settings = await page.locator('dialog').innerText();
if (!/Software\s+0\.4\.0/.test(settings)) problems.push('No version');
if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
for (const name of ['Send now', 'Allow it', 'Turn it on', 'Text log', 'Stop logging'])
	await page.getByRole('button', { name }).click();
await page.getByRole('switch', { name: 'Keep the screen on' }).click();
// Back goes from the Software page to the settings, and from there out. Android hears of neither step but the last.
const dialogs = page.locator('dialog');
const back = () => page.evaluate(() => window.car.back());
/** What the phone was told last about what's on the screen. */
const shown = () =>
	page.evaluate(() =>
		JSON.parse(window.calls.findLast((call) => call.startsWith('showing')).slice('showing '.length))
	);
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
await page.getByRole('button', { name: 'svelte.dev' }).click();
await page.getByRole('button', { name: 'SIL Open Font License' }).click();
if (!(await dialogs.last().innerText()).includes('PERMISSION & CONDITIONS'))
	problems.push('No license text in the acknowledgements');
await back();
await page.waitForTimeout(100);
if ((await dialogs.count()) !== 1)
	problems.push('Back doesn’t lead from the acknowledgements to the settings');
await back();
if (await dialogs.count()) problems.push('Back leaves the settings open');
const isAboutTheScreen = (call) => call.startsWith('showing');
const allCalls = await page.evaluate(() => window.calls);
const calls = allCalls.filter((call) => !isAboutTheScreen(call)).join(', ');
// The Car screen, the settings over it, and the Car screen again.
const wishes = allCalls.filter(isAboutTheScreen).map((call) => call.slice('showing '.length));
if (
	wishes.length !== 3 ||
	!wishes[0].includes('hv_soc_pct') ||
	wishes[1] !== '{}' ||
	wishes[2] !== wishes[0]
)
	problems.push(`The phone was told that this is on the screen: ${wishes.join(', then ')}`);

// The screens: Drive comes by itself, flows run at 30 frames a second, and nothing else draws.
const open = async (name) => {
	await page.locator('nav').getByRole('button', { name }).click();
	await send('live', driving);
	await page.waitForTimeout(2800);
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
await send('live');
await page.waitForTimeout(500);
// Setting off: the camera takes over a second around the car, and the speed isn't a frame late for it.
const swinging = await page.evaluate(() => window.frames3d);
const firstFrame = page.evaluate(
	() =>
		new Promise((done) => {
			const receive = window.car.receive;
			window.car.receive = (state) => {
				receive(state);
				window.car.receive = receive;
				requestAnimationFrame(() => {
					const speed = document.querySelector('.speed .big');
					const box = speed?.getBoundingClientRect();
					const top =
						box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
					done(speed && speed.contains(top) ? speed.textContent.trim() : 'nothing');
				});
			};
		})
);
await send('live', driving);
if ((await firstFrame) !== '60')
	problems.push(`The first frame of Drive shows ${await firstFrame}`);
if (!(await page.locator('nav [aria-current]').innerText()).includes('Drive'))
	problems.push('Setting off doesn’t open Drive');
await page.waitForTimeout(1000);
expect('Swinging to the back', (await page.evaluate(() => window.frames3d)) - swinging, 15, 40);
await page.waitForTimeout(2000);
expect('Drive', await draws(), 0, 0);
// The road: lines and a car ahead that keeps its distance cost nothing, one that comes closer at most 30 a second.
const lanes = { lane_left: 'solid', lane_right: 'solid', lead_m: 40 };
await draws(lanes);
expect('Drive, lanes and a car ahead', await draws(lanes), 0, 0);
let lead = 40;
const closing = await page.evaluate(() => window.frames3d);
for (let i = 0; i < 10; i++) {
	await send('live', { ...driving, ...lanes, lead_m: (lead -= 1.5) });
	await page.waitForTimeout(200);
}
expect('Drive, closing in', (await page.evaluate(() => window.frames3d)) - closing, 10, 70);
await draws();
await draws();
expect('Drive, alone again', await draws(), 0, 0);
// What repeats on the painted car draws while it does, and only then. The first draws are the change itself.
const repeating = {
	'turn signal': [{ turn: 'left' }, 8, 32],
	wipers: [{ wiper_front: 'on' }, 20, 65],
	'belt reminder': [{ seat_passenger: 'occupied', belt_passenger: 'off' }, 20, 65]
};
for (const [what, [values, least, most]] of Object.entries(repeating)) {
	await draws(values);
	expect(`Drive, ${what}`, await draws(values), least, most);
	await draws();
	expect(`Drive, after the ${what}`, await draws(), 0, 0);
}
await draws({ lights: 'high', brake_lights: 'on', window_fl_pct: 50, belt_driver: 'on' });
expect(
	'Drive, all lit',
	await draws({ lights: 'high', brake_lights: 'on', window_fl_pct: 50, belt_driver: 'on' }),
	0,
	0
);
await draws();

// Drive's power display: light runs while power does, its last half minute sinks away with few frames, and then it's still.
const power = (more) => draws(more, 'framesPower');
const coasting = { rpm: 0, hv_current_a: 0 };
expect('Power, charging', await power(), 35, 70);
expect('Power, on battery', await power({ rpm: 0, hv_current_a: 60 }), 35, 70);
await hide(true);
expect('Power, hidden', await power(), 0, 0);
await hide(false);
expect('Power, seen again', await power(), 35, 70);
await power(coasting);
expect('Power, what was sinks', await power(coasting), 8, 24);
ahead = 60_000;
await power(coasting);
expect('Power, resting', await power(coasting), 0, 0);
await power({ rpm: 0, hv_current_a: 2, speed_kmh: 0, gear: 'D' });
expect('Power, red light', await power({ ...coasting, speed_kmh: 0, gear: 'D' }), 0, 0);
await power();

// On its side, Drive is tight: the power display gives way, and the speed and every warning stay whole.
const warned = {
	seat_passenger: 'occupied',
	belt_passenger: 'off',
	door_rl: 'open',
	parking_brake: 'on',
	speed_kmh: 118,
	gear: 'D',
	lights: 'low'
};
for (const height of [448, 424, 400]) {
	await page.setViewportSize({ width: 997, height });
	await send('live', { ...driving, ...warned });
	await page.waitForTimeout(300);
	const parts = await page.evaluate(() =>
		[
			'.telltales',
			'.speed .big',
			'.belt',
			'.troubles li:nth-child(1)',
			'.troubles li:nth-child(2)',
			'.power .words'
		].map((what) => {
			const { top, bottom } = document.querySelector(what)?.getBoundingClientRect() ?? {};
			return { what, top, bottom };
		})
	);
	parts.forEach(({ what, top, bottom }, i) => {
		// The words may go when there's no room at all, but never lie over a warning.
		if (i === 5 && !bottom) return;
		if (top === undefined || (bottom > height && i < 5) || (i && top < parts[i - 1].bottom - 1))
			problems.push(`On its side, ${height} high: no room for ${what}`);
	});
	const bar = await page.locator('canvas.power').boundingBox();
	console.log(
		`Warnings, ${height} high: the power display has ${Math.round(bar?.height ?? 0)} pixels`
	);
}
await page.setViewportSize({ width: 448, height: 997 });
await power();

// Drive modes and consumption: nothing without them, words with them, and numbers that change don't draw the 3D car.
if ((await page.locator('header li').count()) || (await page.getByText('This trip').count()))
	problems.push('Modes or consumption without a source');
let counted = { km: 5, liters: 0.3 };
const burn = async () => {
	const before = await page.evaluate(() => window.frames3d);
	for (let i = 0; i < 20; i++) {
		counted = { km: counted.km + 0.0033, liters: counted.liters + 0.00015 };
		await page.evaluate(
			([values, counted]) => {
				const now = Date.now();
				const signals = Object.entries(values).map(([key, value]) => [
					key,
					{ [typeof value === 'number' ? 'num' : 'text']: value, ts: now, tier: 'fast' }
				]);
				window.car.receive({
					now,
					link: { phase: 'live', since: now },
					signals: Object.fromEntries(signals),
					upload: { pending: 5 },
					app: { version: '0.4.0', built: '2026-12-28' },
					settings: { keepScreenOn: true, learnDoors: true, adapterName: 'VLINK' },
					trip: { id: 'a', startedAt: now - 600_000 },
					fuel: { checked: false, trip: { ...counted, ts: now } }
				});
			},
			[{ ...driving, odometer_km: 123123, drive_mode: 'eco', ev_mode: 1 }, counted]
		);
		await page.waitForTimeout(200);
	}
	return (await page.evaluate(() => window.frames3d)) - before;
};
await burn();
expect('Drive, burning fuel', await burn(), 0, 0);
if ((await page.locator('header').innerText()).replace(/\s+/g, ' ').trim() !== 'Connected ECO EV')
	problems.push('The modes are missing');
const consumption = await page.locator('.total').innerText();
for (const text of ['This trip, estimated', '6.0', 'Now', '4.5'])
	if (!consumption.includes(text)) problems.push(`Not in the consumption: ${text}`);
await draws();
await draws();

await open('Energy');
expect('Energy', await draws(), 20, 75);
expect('Power, on another screen', await power(), 0, 0);
await hide(true);
expect('Energy, hidden', await draws(), 0, 0);
await hide(false);
await open('Trips');
expect('Trips', await draws(), 0, 0);

// Words on the car: whole, inside the picture, and off each other, however a finger turns it.
const texts = () =>
	page.evaluate(() => {
		const boxes = [...document.querySelectorAll('.stage svg text')].map((text) => ({
			text: text.textContent.trim(),
			box: text.getBoundingClientRect(),
			stage: text.closest('.stage').getBoundingClientRect()
		}));
		const page = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
		const headers = [...page.querySelectorAll('header > *')].map((part) => {
			const range = document.createRange();
			range.selectNodeContents(part);
			return { text: 'the header', box: range.getBoundingClientRect() };
		});
		const wrong = [];
		boxes.forEach(({ text, box, stage }, i) => {
			if (
				box.left < stage.left ||
				box.right > stage.right ||
				box.top < 0 ||
				box.bottom > stage.bottom
			)
				wrong.push(`“${text}” leaves the picture`);
			for (const other of [...boxes.slice(i + 1), ...headers])
				if (
					box.left < other.box.right &&
					other.box.left < box.right &&
					box.top < other.box.bottom &&
					other.box.top < box.bottom
				)
					wrong.push(`“${text}” covers ${other.text}`);
		});
		return { count: boxes.length, wrong };
	});
const tires = { tire_fl_bar: 2.4, tire_fr_bar: 2.4, tire_rl_bar: 2.3, tire_rr_bar: 2.1 };
const panes = { window_fl_pct: 25, window_fr_pct: 50, window_rl_pct: 75, window_rr_pct: 100 };
const parkedNow = { speed_kmh: 0, gear: 'P', cabin_c: 21, seat_heat_fl_c: 31, seat_heat_fr_c: 12 };
const labelled = {
	shut: ['Car', { ...parkedNow, ...tires }, 4],
	'a door and the windows': ['Car', { ...parkedNow, ...tires, ...panes, door_rl: 'open' }, 6],
	'everything open': [
		'Car',
		{
			...parkedNow,
			...tires,
			...panes,
			...Object.fromEntries(
				['door_fl', 'door_fr', 'door_rl', 'door_rr', 'tailgate', 'hood'].map((key) => [key, 'open'])
			)
		},
		6
	],
	'warm parts': [
		'Energy',
		{ ...parkedNow, ...driving, hv_battery_c: 24, inverter_c: 41, mg2_c: 52, mg1_c: 47 },
		4
	]
};
for (const size of [
	{ width: 448, height: 997 },
	{ width: 997, height: 448 }
]) {
	await page.setViewportSize(size);
	for (const [what, [screen, values, least]] of Object.entries(labelled)) {
		// Off the road first, so Car and its values are what's shown.
		await send('live', values);
		await page.locator('nav').getByRole('button', { name: screen }).click();
		await send('live', values);
		await page.waitForTimeout(1200);
		const stage = await page.locator('.stage').boundingBox();
		const wrong = new Set();
		const seen = [];
		const look = async () => {
			const found = await texts();
			seen.push(found.count);
			found.wrong.forEach((problem) => wrong.add(problem));
		};
		await look();
		const [x, y] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
		// All the way round, and up and down on the way.
		for (let pull = 0; pull < 5; pull++) {
			await page.mouse.move(x - 80, y);
			await page.mouse.down();
			for (let step = 1; step <= 8; step++) {
				await page.mouse.move(x - 80 + step * 20, y + 60 * Math.sin((pull * 8 + step) / 6));
				await page.waitForTimeout(40);
				await look();
			}
			await page.mouse.up();
			await send('live', values);
		}
		console.log(`Words, ${what}, ${size.width} wide: ${Math.min(...seen)} to ${Math.max(...seen)}`);
		if (seen[0] < least) problems.push(`Words, ${what}: only ${seen[0]}`);
		for (const problem of wrong) problems.push(`Words, ${what}, ${size.width} wide: ${problem}`);
	}
}
await page.setViewportSize({ width: 448, height: 997 });
await send('live', driving);
await page.waitForTimeout(300);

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

// The pages behind Service's battery and fault code rows: only while parked. Their history comes on request, and the battery's picture stands still.
const facts = {
	hv_block_min_v: 25.6,
	hv_block_max_v: 25.64,
	hv_block_count: 8,
	battery_12v: 14.6,
	fault_codes: '',
	fault_count: 0,
	...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`hv_block_${n}_v`, 25.6 + n / 200]))
};
await send('live', { ...driving, ...facts });
const pastRow = (name) => page.getByRole('button', { name, exact: true });
if (await pastRow('Battery blocks').count()) problems.push('On the road, Service asks for a tap');
await send('adapter-only', facts);
const golden = JSON.parse(
	await readFile(new URL('../../catalog/history-golden.json', import.meta.url), 'utf8')
);
const tell = (history) =>
	page.evaluate(([history]) => window.car.receiveHistory(history), [history]);
await pastRow('Battery blocks').click();
if ((await shown()).hv_block_1_v !== 3)
	problems.push('The phone doesn’t know that the blocks are open');
if (!(await has('Getting the history')))
	problems.push('The history page doesn’t say that it’s waiting');
await tell({ fetchedAt: Date.now(), drives: [golden.drive, { id: 5 }], adapter: 'odd' });
await page.waitForSelector('.battery[data-ready=true]');
await page.locator('dialog').getByRole('button', { name: 'All', exact: true }).click();
await page.locator('dialog').getByRole('button', { name: 'Block 2, 25.61 V' }).click();
if (!(await has(/Block 2 is .* from the middle while the battery rested/)))
	problems.push('The blocks aren’t compared');
await page.waitForTimeout(500);
const batteryFrames = await page.evaluate(() => window.frames3d);
await page.waitForTimeout(2000);
expect(
	'The battery, untouched',
	(await page.evaluate(() => window.frames3d)) - batteryFrames,
	0,
	0
);
await back();
await page.waitForTimeout(100);
await pastRow('Fault codes').click();
await tell({ problem: 'Can’t reach the NAS right now.', drives: [] });
if (!(await has('only what’s still on this phone')))
	problems.push('A short history doesn’t say why');
await tell({ fetchedAt: Date.now(), drives: [golden.drive] });
for (const text of ['P0A80', 'P0420', 'The codes were cleared in between.'])
	if (!(await page.locator('dialog').innerText()).includes(text))
		problems.push(`Not on the fault codes’ page: ${text}`);
await back();
await page.waitForTimeout(100);
await pastRow('12 V battery').click();
await tell({ fetchedAt: Date.now(), drives: [], adapter: [[Date.now() - 9e6, 12600, 3e7, null]] });
if (!(await has('12.6 V at rest'))) problems.push('A rested battery’s voltage is missing');
await send('live', { ...driving, ...facts });
await page.waitForTimeout(300);
if (await dialogs.count()) problems.push('Setting off leaves a history page open');
if ((await shown()).mil !== 3) problems.push('The phone doesn’t know that Service is open again');
const historyCalls = await page.evaluate(() =>
	window.calls.filter((call) => call.startsWith('historyOpen')).join(', ')
);
if (historyCalls !== Array(3).fill('historyOpen true, historyOpen false').join(', '))
	problems.push(`The history pages called: ${historyCalls}`);

// A maintenance guide: only while parked, one step at a time, its ticks go to the phone, and a picture that stands still draws nothing.
const oil = (on) =>
	page.evaluate(
		([on]) =>
			window.car.receiveCrm({
				fetchedAt: Date.now(),
				car: {
					maintenance: [
						{
							id: '7',
							name: 'oil change',
							state: 'ok',
							tone: 'bad',
							last: { on },
							how_to:
								'<img src=x onerror=alert(1)> [mine](https://example.com/a_(1)), [not one](http://example.com)'
						}
					]
				}
			}),
		[on]
	);
await oil('2025-01-02');
if (await page.getByRole('button', { name: 'Oil change' }).count())
	problems.push('On the road, a guide asks for a tap');
await send('adapter-only');
const top = () => dialogs.last();
const button = (name) => top().getByRole('button', { name, exact: true });
await page.getByRole('button', { name: 'Oil change' }).click();
if (!(await has('<img src=x onerror=alert(1)>'))) problems.push('The notes aren’t text');
if (await top().locator('img').count()) problems.push('The notes made an element');
await button('mine').click();
if (await button('not one').count()) problems.push('A link without https');
await top().getByRole('checkbox', { name: 'Engine oil' }).click();
await button('Start over').click();
await button('Keep them').click();
await button('Continue').click();
await page.waitForSelector('.stage [data-ready=true]');
const words = new Set();
for (const size of [
	{ width: 448, height: 997 },
	{ width: 997, height: 448 }
]) {
	await page.setViewportSize(size);
	for (let step = 0; step < 12; step++) {
		await page.waitForTimeout(1300);
		(await texts()).wrong.forEach((problem) => words.add(`${problem}, ${size.width} wide`));
		await button(size.width < 500 ? 'Done' : 'Next step').click();
	}
}
for (const problem of words) problems.push(`A guide’s names: ${problem}`);
await page.setViewportSize({ width: 448, height: 997 });
const still = async (what) => {
	const before = await page.evaluate(() => window.frames3d);
	await page.waitForTimeout(2000);
	expect(what, (await page.evaluate(() => window.frames3d)) - before, 0, 0);
};
await button('Previous step').click();
await page.waitForTimeout(6000);
await still('A guide’s step');
const where = () => top().locator('header span').innerText();
const [here, words2] = [await where(), await top().locator('.words').boundingBox()];
await page.mouse.move(350, words2.y + 40);
await page.mouse.down();
await page.mouse.move(150, words2.y + 50, { steps: 4 });
await page.mouse.up();
if ((await where()) === here) problems.push('A swipe doesn’t lead to the next step');
await button('All steps').click();
if ((await top().getByRole('checkbox', { checked: true }).count()) !== 12)
	problems.push('Not all ticks are in the list');
await back();
await back();
const lastSave = await page.evaluate(() =>
	window.calls.findLast((call) => call.startsWith('saveProgress 7 '))
);
const saved = JSON.parse(lastSave.slice('saveProgress 7 '.length));
if (saved.done.length !== 12 || saved.packed[0] !== 'parts/Engine oil' || !saved.at)
	problems.push(`The phone got ${lastSave}`);
await page.waitForTimeout(100);
if (!(await button('Continue').count())) problems.push('A guide doesn’t go on');
await page.evaluate(([saved]) => window.car.receiveProgress({ 7: saved }), [saved]);
if (!(await button('Continue').count())) problems.push('Ticks from the phone don’t count');
await oil('2999-01-02');
if (!(await button('Start').count()))
	problems.push('Done in the CRM, and the ticks are still there');
await button('Start').click();
await page.waitForTimeout(300);
await send('live', driving);
await page.waitForTimeout(300);
if (await dialogs.count()) problems.push('Setting off leaves a guide open');
const guideCalls = await page.evaluate(() =>
	window.calls
		.slice(window.calls.findIndex((call) => call === 'openLink https://example.com/a_(1)'))
		.filter((call) => /^(openLink|setKeep)/.test(call))
		.join(', ')
);
// On the road the setting decides about the screen, and it's on.
if (
	guideCalls !==
	'openLink https://example.com/a_(1), setKeepScreenOn true, setKeepScreenOn false, setKeepScreenOn true'
)
	problems.push(`A guide called: ${guideCalls}`);

await page.emulateMedia({ reducedMotion: 'reduce' });
await open('Energy');
expect('Energy, reduced motion', await draws(), 0, 1);
await open('Drive');
const everything = Object.assign(
	{ ...lanes, lane_left: 'orange' },
	...Object.values(repeating).map(([values]) => values)
);
await draws(everything);
expect('Drive, reduced motion', await draws(everything), 0, 0);
expect('Power, reduced motion', await power(everything), 1, 4);
// Off the road, every way of getting nothing from the car has the button, on both screens.
for (const phase of ['adapter-only', 'connecting', 'car-silent', 'stopped'])
	for (const screen of ['Drive', 'Car']) {
		await page.locator('nav').getByRole('button', { name: screen }).click();
		await send(phase);
		if ((await page.getByRole('button', { name: 'Reconnect' }).count()) !== 1)
			problems.push(`${screen}, ${phase}: no Reconnect, or more than one`);
	}
const contexts = await page.evaluate(() => window.contexts);
// One for the car, and the battery page's own while it was open.
if (contexts !== 2) problems.push(`${contexts} WebGL contexts`);
const expected =
	'ready, setKeepScreenOn false, settingsOpen false, openDirections, openMapCredit, reconnect, openBluetoothSettings, setKeepScreenOn true, settingsOpen true, ' +
	'sendNow, fixAutoStart, fixLocation, openLog, disconnect, saveSetting keepScreenOn false, openLink https://svelte.dev, settingsOpen false';
if (calls !== expected) problems.push(`Called: ${calls}`);
await browser.close();
console.log(problems.length ? problems.join('\n') : 'The build works.');
process.exitCode = problems.length ? 1 : 0;
