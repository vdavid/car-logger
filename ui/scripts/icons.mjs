// Fetches the app's icons and writes `src/icons.json`, plus the icon libraries' licenses. The build and the app never need this:
// both files are in git. To add an icon, add its name to a list below and run `pnpm icons`.
//
// `tabler` is for everything general: https://tabler.io/icons. `tablerFilled` has the same names, and gets `-filled` behind them.
// `pictogrammers` is for what only cars have, like dashboard symbols: https://pictogrammers.com/library/mdi/
import { mkdirSync, writeFileSync } from 'node:fs';

const tabler = {
	from: 'https://unpkg.com/@tabler/icons@3.62.0',
	outline: [
		// Navigation and buttons
		'steering-wheel',
		'car',
		'bolt',
		'route',
		'tool',
		'settings',
		'chevron-left',
		'chevron-right',
		'chevron-down',
		'x',
		// Costs, maintenance, and the service log
		'gas-station',
		'shield-check',
		'receipt-tax',
		'clipboard-check',
		'parking',
		'road',
		'wheel',
		'bucket-droplet',
		'wiper',
		'wiper-wash',
		'engine',
		'battery-automotive',
		'snowflake',
		'bulb',
		'car-suspension',
		'automatic-gearbox',
		'key',
		'dots-circle-horizontal',
		// Facts
		'battery-3',
		'droplet-half',
		'temperature',
		'adjustments',
		'car-fan',
		'armchair-2',
		'circuit-motor',
		'circuit-generator',
		'cpu',
		'gauge',
		'dashboard',
		'camera',
		'clock',
		'list-search',
		// Guides
		'check',
		'square',
		'square-check',
		'alert-triangle',
		'list-check',
		'player-play',
		'calendar-due',
		'history',
		'stairs-up',
		'shopping-cart',
		'tools',
		'notes',
		'book-2',
		'help-circle',
		// Drive modes, consumption, and what a trip's was about
		'leaf',
		'chevrons-up',
		'arrow-down-right',
		'arrow-up-right',
		'engine-off',
		'arrow-back-up',
		// Settings
		'bluetooth',
		'cloud-up',
		'power',
		'map-pin',
		'sun',
		'ear',
		'bell',
		'file-text',
		'versions',
		'heart-handshake'
	],
	filled: ['arrow-big-left', 'arrow-big-right']
};
const pictogrammers = {
	from: 'https://unpkg.com/@mdi/svg@7.4.47',
	icons: [
		'car-light-high',
		'car-light-dimmed',
		'car-light-fog',
		'car-parking-lights',
		'car-brake-parking',
		'seatbelt',
		'car-seat-heater',
		'car-coolant-level',
		'car-brake-fluid-level',
		'car-brake-worn-linings',
		'oil',
		'air-filter',
		'car-windshield-outline',
		'car-electric-outline'
	]
};

async function get(url) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${response.status} for ${url}`);
	return (await response.text()).replaceAll('\r\n', '\n');
}

/** All of an icon's paths as one. Anything but plain paths in a 24 by 24 box needs a look first. */
async function pathOf(url) {
	const svg = await get(url);
	const shapes = [...svg.matchAll(/<(\w+)\s([^>]*?)\/?>/g)].filter(([, tag]) => tag !== 'svg');
	const paths = shapes
		.filter(([, , attributes]) => !attributes.includes('M0 0h24v24H0z'))
		.map(([, tag, attributes]) => {
			const d = attributes.match(/\bd="(M[^"]+)"/)?.[1];
			if (tag !== 'path' || !d) throw new Error(`Not a plain path in ${url}`);
			return d;
		});
	if (!svg.includes('viewBox="0 0 24 24"') || !paths.length) throw new Error(`Odd icon: ${url}`);
	return paths.join('');
}
const all = async (names, url, as = (name) => name) =>
	Object.fromEntries(
		await Promise.all(names.map(async (name) => [as(name), await pathOf(url(name))]))
	);

const line = await all(tabler.outline, (name) => `${tabler.from}/icons/outline/${name}.svg`);
const solid = {
	...(await all(
		tabler.filled,
		(name) => `${tabler.from}/icons/filled/${name}.svg`,
		(name) => `${name}-filled`
	)),
	...(await all(pictogrammers.icons, (name) => `${pictogrammers.from}/svg/${name}.svg`))
};
for (const name of Object.keys(solid)) if (line[name]) throw new Error(`Two icons named ${name}`);

const file = (path) => new URL(`../src/${path}`, import.meta.url);
writeFileSync(file('icons.json'), JSON.stringify({ line, solid }, null, '\t') + '\n');
mkdirSync(file('licenses/'), { recursive: true });
writeFileSync(file('licenses/tabler-icons.txt'), await get(`${tabler.from}/LICENSE`));
writeFileSync(file('licenses/pictogrammers.txt'), await get(`${pictogrammers.from}/LICENSE`));
console.log(`${Object.keys(line).length + Object.keys(solid).length} icons`);
