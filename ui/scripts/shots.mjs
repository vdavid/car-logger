// Still screenshots of the simulator's scenes. Start `pnpm dev` first, then `pnpm shots [out-dir] [shot ...]`.
// A shot is `scene:seconds@screen+action`: without `@screen` the app picks it, and `:seconds` holds the scene there. Actions: `settings` opens them, `software` opens their Software page, `discovery` their Discovery mode with an item that's ready, `thanks` their Acknowledgements (`license`: with one license's text), `tap` taps the car
// (Energy's close-up), `first` opens the newest trip that ended, `fuel` switches Trips to Fuel, `costs` opens its cost per km (`costtires`, `costparking`: with that part unfolded, `costyears`: at the end), `rest` unfolds Service's other maintenance, `log` shows the
// whole service log, `task=oil change,step=plug-out` opens a guide (`step=end` its last page, `list=1` with a step the list of all steps), `inside` switches Car to its inside, and `readings` opens All readings, `row` with one row and one group's raw answers unfolded, `find` with a search.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium } from 'playwright-core';

const [out = 'screenshots', ...only] = process.argv.slice(2);
const port = process.env.PORT ?? 21873;
const at = {
	'cold-start': 40,
	city: 26,
	'real-driving': 14,
	motorway: 12,
	fault: 14,
	'link-lost': 13,
	'crm-driving': 14,
	// Mid-blink.
	'live-hazard': 0.2,
	'live-road-brake': 0.2,
	drive: 84.5
};
const all = [
	'real-driving real-parked real-driving@energy real-driving@energy+tap real-driving@trips real-parked@trips+first real-parked@service',
	'starting no-permission not-paired connecting reconnecting adapter-only car-silent car-silent@car car-silent+settings bluetooth-off away-stopped away-stopped@drive away-stopped@energy away-stopped@service',
	'parked parked-looking parked-no-tiles parked-rough parked-no-spot parked-no-location parked-faults parked-faults@service parked@service lost-for-good fresh',
	'city@drive motorway fault fault@service link-lost link-lost@energy stale-values everything everything@energy open-tailgate open-all',
	'energy-standing@energy energy-electric@energy energy-engine@energy energy-engine-charging@energy energy-both@energy',
	'energy-braking@energy energy-coasting@energy energy-warming-up@energy energy-standing-charging@energy energy-stale@energy',
	'energy-engine@drive energy-braking@drive real-parked+settings real-parked+software real-parked+discovery real-parked+thanks real-parked+license real-driving+settings settings-trouble+settings',
	'crm-due@service crm-due@service+rest crm-fine@service crm-long@service+log crm-quiet@service+log crm-old@service crm-old@trips+fuel crm-due@trips crm-due@trips+fuel crm-due@trips+costs crm-due@trips+costtires crm-due@trips+costparking crm-due@trips+costyears',
	'live-windows-50 live-family+inside live-lights-low live-lights-high live-hazard live-steering live-road@drive live-road-brake@drive live-road-high@drive',
	'living-parked living-parked+inside living-open living-open+inside living-window living-old-tires living-parked@energy road-left road-lamps road-belt road-belts',
	'drive',
	'sign-limit sign-over sign-all sign-no-overtaking road-close road-full road-warnings',
	'living-parked@service living-parked@service+readings living-parked@service+row living-parked@service+find',
	'crm-due@trips+first crm-empty@service crm-driving@service crm-driving@trips crm-due+settings crm-empty+settings',
	'mode-eco mode-power mode-ev mode-eco-ev mode-power-ev fuel-road fuel-battery fuel-light fuel-light-engine fuel-light-fault fuel-heavy fuel-queue fuel-start fuel-new fuel-stale fuel-crowded fuel-parked fuel-away fuel-parked@trips fuel-parked@trips+first fuel-parked@trips+fuel',
	'crm-snoozed@service crm-asleep@service crm-no-dot+settings',
	'history-year@service',
	...['year', 'month', 'one', 'offline', 'old', 'bare', 'constant', 'none', 'faults'].map((name) =>
		['blocks', 'faults', 'twelve'].map((page) => `history-${name}@service+past=${page}`).join(' ')
	),
	'health-mixed@service health-early@service',
	...['mixed', 'fine', 'early', 'offline', 'none'].map(
		(name) => `health-${name}@service+past=health`
	),
	'health-mixed@service+past=egr',
	...['blocks', 'twelve'].map((page) =>
		['drive', 'all'].map((span) => `history-year@service+past=${page},span=${span}`).join(' ')
	)
]
	.flatMap((line) => line.split(' '))
	.concat(
		[
			'oil change',
			'oil change,step=jack-front',
			'oil change,step=plug-in',
			'oil change,step=plug-in,list=1',
			'oil change,step=end',
			'roof box',
			'wheel alignment',
			'switch to winter tires,step=corners/fl/tighten',
			'switch to winter tires,step=corners/rr/wheel-off',
			'coolant level check,step=engine-tank',
			'12V battery check,step=open-menu',
			'12V battery check,step=read-load',
			'12V battery check,step=measure',
			'cabin filter,step=filter-out',
			'bulb check,step=brake'
		].map((guide) => `crm-guides@service+task=${guide}`)
	);

/** `SCALE=2 pnpm shots …` for a sharp picture on a dense screen. */
const scale = Number(process.env.SCALE ?? 1);

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	executablePath:
		process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	args: ['--enable-gpu', '--use-angle=metal', `--crash-dumps-dir=${homedir()}/Library/Caches`]
});
for (const [shape, width, height] of [
	['portrait', 448, 997],
	['landscape', 997, 448]
]) {
	const context = await browser.newContext({
		viewport: { width, height },
		deviceScaleFactor: scale
	});
	const page = await context.newPage();
	page.on('pageerror', (error) => console.error(error));
	page.on('console', (message) => message.type() === 'error' && console.error(message.text()));
	for (const shot of only.length ? only : all) {
		const [, scene, seconds, screen, action] = shot.match(
			/^([^:@+]+)(?::([\d.]+))?(?:@(\w+))?(?:\+(.+))?$/
		);
		/** `task=oil change,step=plug-out` opens a guide there. */
		const guide =
			action?.startsWith('task=') &&
			new URLSearchParams(action.split(',').map((part) => part.split('=')));
		/** `past=blocks,span=all` opens a page behind Service, and `span` picks how much of its history. */
		const past =
			action?.startsWith('past=') &&
			new URLSearchParams(action.split(',').map((part) => part.split('=')));
		await page.goto(
			`http://127.0.0.1:${port}/?scene=${scene}&t=${seconds ?? at[scene] ?? 0}${screen ? `&screen=${screen}` : ''}${guide ? `&${guide}` : ''}${past ? `&past=${past.get('past')}` : ''}`
		);
		if (screen !== 'trips' && screen !== 'service') {
			await page.waitForSelector('[data-ready=true]', { state: 'attached', timeout: 20_000 });
			// Drive's road view takes its time.
			await page.waitForTimeout(3200);
		} else {
			await page.waitForSelector('main > *');
			// The health comes a moment later.
			if (scene.startsWith('health-')) await page.waitForTimeout(300);
		}
		if (guide && guide.has('step')) {
			await page.waitForSelector('[data-ready=true]', { timeout: 20_000 });
			await page.waitForTimeout(1600);
		}
		if (past) {
			await page.locator('dialog .history > *').first().waitFor();
			const span = { drive: 'Drive', all: 'All' }[past.get('span')];
			if (span)
				await page.locator('dialog').getByRole('button', { name: span, exact: true }).click();
			if (await page.locator('.battery').count())
				await page.waitForSelector('.battery[data-ready=true]', { timeout: 20_000 });
			await page.waitForTimeout(500);
			// All of the page in one picture, however long it is. On its side, that would turn it upright.
			const tall = await page.locator('dialog').evaluate((dialog) => dialog.scrollHeight);
			if (shape === 'portrait')
				await page.setViewportSize({ width, height: Math.max(height, tall) });
			await page.waitForTimeout(400);
			await page.screenshot({ path: `${out}/${shot.replace(/[^\w.-]+/g, '-')}-${shape}.png` });
			await page.setViewportSize({ width, height });
			continue;
		}
		// A blinking arrow could be caught while it's dark.
		await page.addStyleTag({ content: '.arrow { animation: none !important }' });
		if (['settings', 'software', 'discovery', 'thanks', 'license'].includes(action))
			await page.getByRole('button', { name: 'Settings' }).click();
		if (action === 'software') await page.getByRole('button', { name: 'Software' }).click();
		if (action === 'discovery') {
			await page.getByRole('button', { name: 'Discovery mode' }).click();
			await page.getByRole('button', { name: 'Turn it on' }).click();
			await page.getByRole('button', { name: 'Next: Driver’s door' }).click();
			await page.getByText('Ready', { exact: true }).waitFor();
		}
		if (action === 'thanks' || action === 'license')
			await page.getByRole('button', { name: 'Acknowledgements' }).click();
		if (action === 'license') await page.getByRole('button', { name: 'MIT' }).first().click();
		if (action === 'first') await page.locator('.trip').first().click();
		if (action === 'fuel') await page.getByRole('button', { name: 'Fuel', exact: true }).click();
		if (action?.startsWith('cost')) {
			await page.getByRole('button', { name: 'Fuel', exact: true }).click();
			await page.getByRole('button', { name: 'Cost per km' }).click();
			if (action === 'costtires') await page.getByRole('button', { name: 'Tires' }).click();
			if (action === 'costparking') await page.getByRole('button', { name: 'Parking' }).click();
			if (action === 'costyears')
				await page.locator('dialog').evaluate((dialog) => dialog.scrollTo(0, 9999));
		}
		if (action === 'rest') await page.getByRole('button', { name: 'Everything else' }).click();
		if (action === 'log') {
			await page.getByRole('button', { name: 'Show all' }).click();
			await page.getByRole('heading', { name: 'Service log' }).evaluate((h) => h.scrollIntoView());
		}
		if (action === 'inside') {
			await page.getByRole('button', { name: 'Inside' }).click();
			await page.waitForTimeout(1500);
		}
		if (['readings', 'row', 'find'].includes(action)) {
			await page.getByRole('button', { name: 'All readings' }).click();
			await page.getByRole('heading', { name: 'Engine' }).waitFor();
		}
		if (action === 'row') {
			await page.getByRole('button', { name: 'Coolant temperature' }).click();
			await page
				.getByRole('button', { name: /answers? (is|are) stored/ })
				.first()
				.click();
			await page.locator('dialog').evaluate((dialog) => dialog.scrollTo(0, 0));
		}
		if (action === 'find') {
			await page.getByRole('searchbox').fill('batt');
			await page.waitForTimeout(200);
		}
		if (action === 'tap') {
			await page.locator('.car canvas').click();
			await page.waitForTimeout(1500);
		}
		const { scrollHeight, clientHeight } = await page.$eval('main', (m) => ({
			scrollHeight: m.scrollHeight,
			clientHeight: m.clientHeight
		}));
		if (scrollHeight > clientHeight)
			console.log(`${shot} ${shape} overflows: ${scrollHeight} of ${clientHeight}`);
		await page.screenshot({ path: `${out}/${shot.replace(/[^\w.-]+/g, '-')}-${shape}.png` });
	}
	await context.close();
}
await browser.close();
