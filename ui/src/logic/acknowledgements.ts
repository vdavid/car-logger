/**
 * Whose work the app stands on, for the Acknowledgements page. CREDITS.md says the same with more detail, for whoever reads
 * the source. Everything that ships in the app and asks for its license's text has it here.
 */
import apache from '../licenses/apache-2.0.txt?raw';
import meshoptimizer from '../licenses/meshoptimizer.txt?raw';
import opendbc from '../licenses/opendbc.txt?raw';
import pictogrammers from '../licenses/pictogrammers.txt?raw';
import svelte from '../licenses/svelte.txt?raw';
import tabler from '../licenses/tabler-icons.txt?raw';
import three from '../licenses/three.txt?raw';
import openFont from '../fonts/OFL.txt?raw';

export interface Credit {
	name: string;
	/** Who made it. */
	by: string;
	/** What it does here, and what was changed. */
	note?: string;
	license?: string;
	/** Where to find it, and its license if that's a page. A tap opens it, so `Links.kt` has to have it too. */
	links: string[];
	/** The license in full, where it has to come along. */
	text?: string;
}

/** License files break their lines for a wide screen. This joins each paragraph again, and leaves the words alone. */
export const unwrapped = (text: string) =>
	text
		.trim()
		.replace(/[ \t]+$/gm, '')
		.replace(/([^\n-])\n[ \t]*(?=[^\s-])/g, '$1 ');

export const acknowledgements: { title: string; credits: Credit[] }[] = [
	{
		title: 'What you see',
		credits: [
			{
				name: '2012 Toyota Prius V',
				by: 'Nieve5677 / iori308408',
				note: 'The outside of the 3D car. Smoothed, recolored, and reshaped into the 2015 facelift, with new rims, and cut into doors and panels that open. Everything inside is the app’s own.',
				license: 'CC BY 4.0',
				links: [
					'sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22',
					'creativecommons.org/licenses/by/4.0'
				]
			},
			{
				name: 'Tabler Icons',
				by: 'Paweł Kuna',
				note: 'Most of the icons.',
				license: 'MIT License',
				links: ['tabler.io/icons'],
				text: tabler
			},
			{
				name: 'Material Design Icons',
				by: 'Pictogrammers',
				note: 'The dashboard’s symbols, and a few more that only cars have.',
				license: 'Apache License 2.0',
				links: ['pictogrammers.com/library/mdi'],
				text: `${pictogrammers}\n\n${apache}`
			},
			{
				name: 'Hanken Grotesk',
				by: 'The Hanken Grotesk Project Authors',
				note: 'The font. Cut down to the letters of Europe’s languages.',
				license: 'SIL Open Font License 1.1',
				links: ['github.com/marcologous/hanken-grotesk'],
				text: openFont
			},
			{
				name: 'Swedish road signs',
				by: 'Transportstyrelsen',
				note: 'From Wikimedia Commons.',
				license: 'Public domain',
				links: ['commons.wikimedia.org/wiki/File:Sweden_road_sign_C31-5.svg']
			},
			{
				name: 'OpenStreetMap',
				by: 'OpenStreetMap contributors',
				note: 'The map of the parking spot.',
				license: 'Open Database License',
				links: ['openstreetmap.org/copyright']
			}
		]
	},
	{
		title: 'What the car understands',
		credits: [
			{
				name: 'OBDb',
				by: 'The OBDb community',
				note: 'Most of what the app can ask the car, collected by owners of a Prius v, Auris, Prius, and Lexus CT 200h. The app’s own list builds on theirs, and has the same license.',
				license: 'CC BY-SA 4.0',
				links: ['github.com/OBDb', 'creativecommons.org/licenses/by-sa/4.0']
			},
			{
				name: 'opendbc',
				by: 'comma.ai',
				note: 'What the car says by itself: doors, gears, lights, and road signs.',
				license: 'MIT License',
				links: ['github.com/commaai/opendbc'],
				text: opendbc
			},
			{
				name: 'Gen III Prius custom PIDs',
				by: 'vincent1449p, on PriusChat',
				note: 'Facts about what the hybrid system answers.',
				links: ['priuschat.com/threads/geniii-prius-custom-pids-for-torque-app.98693']
			},
			{
				name: 'X-Gauge commands for the Prius',
				by: 'ScanGauge',
				note: 'A second opinion on the same facts.',
				links: ['scangauge.com/support/x-gauge-commands/prius']
			},
			{
				name: 'Adventures in Automotive Networks',
				by: 'Charlie Miller and Chris Valasek',
				note: 'Their 2013 paper on a 2010 Prius, with a map of its computers.',
				links: ['testerpresent.com.au/DiagInfo/Adventures%20In%20Automotive%20Networks.pdf']
			}
		]
	},
	{
		title: 'What the app is made of',
		credits: [
			{
				name: 'three.js',
				by: 'three.js authors',
				note: 'Draws the 3D car.',
				license: 'MIT License',
				links: ['threejs.org'],
				text: three
			},
			{
				name: 'meshoptimizer',
				by: 'Arseny Kapoulkine',
				note: 'Unpacks the 3D car.',
				license: 'MIT License',
				links: ['github.com/zeux/meshoptimizer'],
				text: meshoptimizer
			},
			{
				name: 'Svelte',
				by: 'Svelte Contributors',
				note: 'Runs the screens.',
				license: 'MIT License',
				links: ['svelte.dev'],
				text: svelte
			},
			{
				name: 'AndroidX',
				by: 'The Android Open Source Project',
				license: 'Apache License 2.0',
				links: ['developer.android.com/jetpack/androidx'],
				text: apache
			},
			{
				name: 'Kotlin and its coroutines',
				by: 'JetBrains and the Kotlin contributors',
				license: 'Apache License 2.0',
				links: ['kotlinlang.org'],
				text: apache
			},
			{
				name: 'Guava’s ListenableFuture and JSpecify',
				by: 'Google and the JSpecify authors',
				note: 'Small pieces that AndroidX needs.',
				license: 'Apache License 2.0',
				links: ['github.com/google/guava', 'jspecify.dev'],
				text: apache
			},
			{
				name: 'Google Play services',
				by: 'Google',
				note: 'Finds the parking spot.',
				license: 'Android Software Development Kit License',
				links: ['developer.android.com/studio/terms']
			}
		]
	},
	{
		title: 'What helped to build it',
		credits: [
			{ name: 'Vite', by: 'VoidZero and Vite contributors', links: ['vite.dev'] },
			{ name: 'glTF Transform', by: 'Don McCurdy', links: ['gltf-transform.dev'] },
			{ name: 'Gradle', by: 'Gradle, Inc.', links: ['gradle.org'] }
		]
	}
];
