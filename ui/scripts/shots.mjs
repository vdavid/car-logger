// Still screenshots of the simulator's scenes. Start `pnpm dev` first, then `pnpm shots [out-dir] [scene ...]`.
// `parked+settings` opens the settings on top of a scene.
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
	'real-parked real-driving starting no-permission bluetooth-off not-paired connecting adapter-only stopped cold-start parked city motorway',
	'fault link-lost stale-values offline-queue open-door-fl open-door-fr open-door-rl open-door-rr open-tailgate open-hood open-all',
	'real-parked+settings real-driving+settings settings-trouble+settings'
].flatMap((line) => line.split(' '));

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
	const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
	const page = await context.newPage();
	page.on('pageerror', (error) => console.error(error));
	page.on('console', (message) => message.type() === 'error' && console.error(message.text()));
	for (const shot of only.length ? only : all) {
		const [scene, settings] = shot.split('+');
		await page.goto(`http://127.0.0.1:21873/?scene=${scene}&t=${at[scene] ?? 0}`);
		await page.waitForSelector('[data-ready=true]', { timeout: 20_000 });
		await page.waitForTimeout(1200);
		const { scrollHeight, clientHeight, scrollWidth, clientWidth } = await page.$eval(
			'main',
			(m) => ({
				scrollHeight: m.scrollHeight,
				clientHeight: m.clientHeight,
				scrollWidth: m.scrollWidth,
				clientWidth: m.clientWidth
			})
		);
		if (scrollHeight > clientHeight || scrollWidth > clientWidth)
			console.log(`${shot} ${shape} overflows: ${scrollWidth}x${scrollHeight}`);
		if (settings) await page.getByRole('button', { name: 'Settings' }).click();
		await page.screenshot({ path: `${out}/${shot.replace('+', '-')}-${shape}.png` });
	}
	await context.close();
}
await browser.close();
