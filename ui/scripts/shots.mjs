// Still screenshots of the simulator's scenes. Start `pnpm dev` first, then `pnpm shots [out-dir] [shot ...]`.
// A shot is `scene@screen+action`: without `@screen` the app picks it. Actions: `settings` opens them, `software` opens their Software page, `tap` taps the car
// (Energy's close-up), `first` opens the newest trip that ended.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium } from 'playwright-core';

const [out = 'screenshots', ...only] = process.argv.slice(2);
const at = {
	'cold-start': 40,
	city: 26,
	'real-driving': 14,
	motorway: 12,
	fault: 14,
	'link-lost': 13
};
const all = [
	'real-driving real-parked real-driving@energy real-driving@energy+tap real-driving@trips real-parked@trips+first real-parked@service',
	'starting no-permission not-paired connecting adapter-only bluetooth-off away-stopped away-stopped@drive away-stopped@energy away-stopped@service',
	'parked parked-looking parked-no-tiles parked-rough parked-no-spot parked-no-location parked-faults parked-faults@service parked@service lost-for-good fresh',
	'city@drive motorway fault fault@service link-lost link-lost@energy stale-values everything everything@energy open-tailgate open-all',
	'energy-standing@energy energy-electric@energy energy-engine@energy energy-engine-charging@energy energy-both@energy',
	'energy-braking@energy energy-coasting@energy energy-warming-up@energy energy-standing-charging@energy energy-stale@energy',
	'energy-engine@drive energy-braking@drive real-parked+settings real-parked+software real-driving+settings settings-trouble+settings'
].flatMap((line) => line.split(' '));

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
		const [, scene, screen, action] = shot.match(/^([^@+]+)(?:@(\w+))?(?:\+(\w+))?$/);
		await page.goto(
			`http://127.0.0.1:21873/?scene=${scene}&t=${at[scene] ?? 0}${screen ? `&screen=${screen}` : ''}`
		);
		if (screen !== 'trips' && screen !== 'service') {
			await page.waitForSelector('[data-ready=true]', { state: 'attached', timeout: 20_000 });
			await page.waitForTimeout(1300);
		} else await page.waitForSelector('main > *');
		if (action === 'settings' || action === 'software')
			await page.getByRole('button', { name: 'Settings' }).click();
		if (action === 'software') await page.getByRole('button', { name: 'Software' }).click();
		if (action === 'first') await page.locator('.trip').first().click();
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
		await page.screenshot({ path: `${out}/${shot.replace(/[@+]/g, '-')}-${shape}.png` });
	}
	await context.close();
}
await browser.close();
