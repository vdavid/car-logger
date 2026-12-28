import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// `wasm-unsafe-eval` is for the model's meshopt decoder, a small WebAssembly module inside the bundle.
const policy =
	"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";

export default defineConfig({
	base: './',
	// `model/` is its own package, with its own test runner.
	test: { include: ['src/**/*.test.ts'] },
	plugins: [
		svelte(),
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
	server: { host: '127.0.0.1', port: 21873, strictPort: true },
	build: { target: 'chrome130', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 }
});
