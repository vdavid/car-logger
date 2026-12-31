import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { placeholderTile } from './src/sim/tiles.ts';

// `wasm-unsafe-eval` is for the model's meshopt decoder, a small WebAssembly module inside the bundle, and `blob:` for the pictures of the
// detailed car's labels, which come out of its files.
const policy =
	"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self' blob:; base-uri 'none'; form-action 'none'";

/** The detailed car isn't in this repo (`src/car/detailed.ts`). Where it is, it says what it needs. */
const detailed = join(import.meta.dirname, 'car/app/vite.mjs');
const more = existsSync(detailed) ? [(await import(pathToFileURL(detailed).href)).default] : [];

export default defineConfig({
	base: './',
	// `model/` is its own package, with its own test runner.
	test: { include: ['src/**/*.test.ts'] },
	plugins: [
		svelte(),
		...more,
		{
			name: 'plate',
			apply: 'build',
			configResolved({ env, logger }) {
				if (!env.VITE_PLATE?.trim())
					logger.warn(
						'\nWARNING: VITE_PLATE is not set, so the car gets blank license plates. Put it in ui/.env.local.\n'
					);
			}
		},
		{
			// In the APK, the native side serves the map's tiles. Here they're made up, and one scene has none.
			name: 'placeholder-tiles',
			apply: 'serve',
			configureServer(server) {
				server.middlewares.use('/tiles', (request, response) => {
					const tile = request.url?.match(/^\/(\d+)\/(\d+)\/(\d+)\.png/);
					response.statusCode = tile && !request.headers.referer?.includes('no-tiles') ? 200 : 404;
					response.setHeader('Content-Type', 'image/svg+xml');
					const [z, x, y] = (tile ?? []).slice(1).map(Number);
					response.end(response.statusCode === 200 ? placeholderTile(z, x, y) : '');
				});
			}
		},
		{
			// The dev server injects inline styles, so the policy is in the built page only.
			name: 'content-security-policy',
			apply: 'build',
			transformIndexHtml: () => [
				{
					tag: 'meta',
					attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
					injectTo: 'head-prepend'
				}
			]
		}
	],
	server: { host: '127.0.0.1', port: Number(process.env.PORT ?? 21873), strictPort: true },
	build: { target: 'chrome130', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 }
});
