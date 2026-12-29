<script lang="ts">
	import { untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { Live } from '../live.svelte';
	import { frameMs } from '../logic/rhythm';
	import { freshness, isStill, momentOf, moves, peak } from '../logic/trace';
	import { colorsOf, drawPower, lightGap } from './powerPicture';

	let { live }: { live: Live } = $props();

	/** The trace moves a pixel or two a second, so it needs few frames. */
	const slowMs = 125;
	/** A new value is there after about half a second, and nothing goes on from it. */
	const easeMs = 140;

	const target = $derived(momentOf(live.energy, live.power, live.measuredAt));
	const share = $derived(target?.share ?? 0);
	const engine = $derived(target?.engine ?? false);
	const flows = $derived(moves(live.energy));

	/** One picture at a time, and the next only when it would look different. */
	function play(canvas: HTMLCanvasElement) {
		const ctx = canvas.getContext('2d')!;
		const colors = colorsOf(canvas);
		const abort = new AbortController();
		const { signal } = abort;
		let size = { width: 0, height: 0 };
		let shown = untrack(() => ({ share, warm: engine ? 1 : 0 }));
		let run = 0;
		let drawnAt = -Infinity;
		let timer = 0;
		let frame = 0;

		/** Milliseconds until it looks different. */
		const wait = () => {
			const reduced = prefersReducedMotion.current;
			const eases = shown.share !== share || shown.warm !== (engine ? 1 : 0);
			if (!reduced && (flows || eases)) return frameMs;
			const now = live.clock();
			const sinking = peak(live.trace, 'out', now) > 0 || peak(live.trace, 'in', now) > 0;
			if (!eases && !sinking && isStill(live.trace, now)) return Infinity;
			return reduced ? 1000 : slowMs;
		};
		const ease = (from: number, to: number, ms: number) => {
			if (prefersReducedMotion.current) return to;
			const next = to + (from - to) * Math.exp(-ms / easeMs);
			return Math.abs(next - to) < 0.004 ? to : next;
		};
		function draw() {
			frame = 0;
			const at = performance.now();
			const passed = Math.min(200, at - drawnAt);
			drawnAt = at;
			const now = live.clock();
			const fresh = freshness(now - (live.measuredAt ?? 0));
			shown = {
				share: ease(shown.share, share, passed),
				warm: ease(shown.warm, engine ? 1 : 0, passed)
			};
			run = (run + ((22 + 90 * Math.abs(shown.share)) * fresh * passed) / 1000) % lightGap;
			const [width, height] = [canvas.width / size.width, canvas.height / size.height];
			ctx.setTransform(width, 0, 0, height, 0, 0);
			drawPower(ctx, colors, {
				...size,
				...shown,
				now,
				fresh,
				trace: live.trace,
				run: flows && !prefersReducedMotion.current ? run : undefined,
				peaks: { out: peak(live.trace, 'out', now), in: peak(live.trace, 'in', now) },
				known: target !== undefined
			});
			plan();
		}
		function plan() {
			clearTimeout(timer);
			cancelAnimationFrame(frame);
			timer = frame = 0;
			if (document.hidden || !size.width) return;
			const ms = drawnAt === -Infinity ? 0 : wait();
			if (ms === Infinity) return;
			const left = drawnAt + ms - performance.now();
			// Ahead of the screen's next frame by a little, so 30 a second stays 30.
			timer = setTimeout(() => (frame = requestAnimationFrame(draw)), Math.max(0, left - 8));
		}

		const resize = new ResizeObserver(() => {
			const { clientWidth: width, clientHeight: height } = canvas;
			const dense = Math.min(3, devicePixelRatio);
			size = { width, height };
			canvas.width = Math.round(width * dense);
			canvas.height = Math.round(height * dense);
			// A new size empties the canvas.
			if (width && !document.hidden) draw();
		});
		resize.observe(canvas);
		document.addEventListener('visibilitychange', plan, { signal });
		$effect(() => {
			void [live.trace, share, engine, flows, prefersReducedMotion.current];
			untrack(plan);
		});
		return () => {
			abort.abort();
			resize.disconnect();
			clearTimeout(timer);
			cancelAnimationFrame(frame);
		};
	}
</script>

<!-- Now is the bar, from the middle: into the battery to the left, out of it to the right. The last half minute sinks away under it. -->
<canvas class="power" aria-hidden="true" {@attach play}></canvas>

<style>
	canvas {
		display: block;
		width: 100%;
		height: 74px;
	}
	@media (orientation: landscape) {
		/* `Drive.svelte` says how much room there is. */
		canvas {
			flex: 0 1 50px;
			height: 50px;
			min-height: 14px;
		}
	}
</style>
