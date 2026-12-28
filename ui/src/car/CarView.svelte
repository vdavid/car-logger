<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { openings, type Openness, type OpeningNode } from '../logic/doors';
	import { drivingView, viewOf } from './camera';
	import type { CarScene, ModelCredit } from './scene';

	interface Props {
		driving: boolean;
		doors: Record<OpeningNode, Openness>;
		credit: ModelCredit | null;
	}
	let { driving, doors, credit = $bindable() }: Props = $props();

	let box: HTMLDivElement;
	let scene = $state.raw<CarScene | null>(null);
	let failed = $state(false);
	/** A lost canvas can't be used again, so each attempt gets a new one. */
	let attempt = $state(0);
	let losses = 0;

	/** From `ui/.env.local`. The dev server needs `&plate` too, so screenshots stay blank unless asked. */
	const plate =
		import.meta.env.DEV && !new URLSearchParams(location.search).has('plate')
			? ''
			: (import.meta.env.VITE_PLATE ?? '');

	const calm = () => driving || matchMedia('(prefers-reduced-motion: reduce)').matches;
	const home = $derived(driving ? drivingView : viewOf(doors));

	function show(canvas: HTMLCanvasElement) {
		const abort = new AbortController();
		let made: CarScene | null = null;
		const lost = (event: Event) => {
			event.preventDefault();
			// Android takes the context from an app in the background now and then: make it again on coming back.
			if (document.hidden)
				document.addEventListener('visibilitychange', () => attempt++, { once: true });
			else if (++losses <= 3) attempt++;
			else failed = true;
		};
		canvas.addEventListener('webglcontextlost', lost);
		void (async () => {
			try {
				const { createCarScene } = await import('./scene');
				if (abort.signal.aborted) return;
				made = await createCarScene({
					canvas,
					plate,
					view: home,
					width: box.clientWidth,
					height: box.clientHeight,
					signal: abort.signal
				});
				if (abort.signal.aborted) return made.dispose();
				made.setVisible(!document.hidden);
				credit = made.credit;
				scene = made;
			} catch (error) {
				if (abort.signal.aborted) return;
				console.error(error);
				failed = true;
			}
		})();
		return () => {
			abort.abort();
			// First, or freeing the context would count as losing it.
			canvas.removeEventListener('webglcontextlost', lost);
			made?.dispose();
			if (scene === made) scene = null;
		};
	}

	// A key, not the objects: a new state comes five times a second, and most change nothing here.
	const doorsKey = $derived(openings.map(({ node }) => doors[node]).join());
	$effect(() => {
		void doorsKey;
		scene?.setDoors(
			untrack(() => doors),
			untrack(calm)
		);
	});
	$effect(() => {
		void doorsKey;
		void driving;
		scene?.setView(
			untrack(() => home),
			matchMedia('(prefers-reduced-motion: reduce)').matches
		);
	});

	onMount(() => {
		const resize = new ResizeObserver(() => scene?.setSize(box.clientWidth, box.clientHeight));
		resize.observe(box);
		const visible = () => scene?.setVisible(!document.hidden);
		document.addEventListener('visibilitychange', visible);
		return () => {
			resize.disconnect();
			document.removeEventListener('visibilitychange', visible);
		};
	});

	let finger: { id: number; x: number; y: number } | null = null;
	function down(event: PointerEvent) {
		if (finger) return;
		finger = { id: event.pointerId, x: event.clientX, y: event.clientY };
		box.setPointerCapture(event.pointerId);
	}
	function move(event: PointerEvent) {
		if (finger?.id !== event.pointerId) return;
		scene?.turn(event.clientX - finger.x, event.clientY - finger.y);
		finger = { id: event.pointerId, x: event.clientX, y: event.clientY };
	}
	function up(event: PointerEvent) {
		if (finger?.id === event.pointerId) finger = null;
	}
</script>

<div
	class="car"
	bind:this={box}
	data-ready={scene !== null}
	role="img"
	aria-label="David’s Prius Plus"
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
>
	{#if failed}
		<div class="failed">
			<p>The 3D car didn’t load. The numbers still work.</p>
			{#if !driving}
				<button
					onclick={() => {
						failed = false;
						losses = 0;
						attempt++;
					}}
				>
					Try again
				</button>
			{/if}
		</div>
	{:else}
		{#key attempt}
			<canvas {@attach show}></canvas>
		{/key}
	{/if}
</div>

<style>
	.car {
		position: relative;
		overflow: hidden;
		min-height: 0;
		touch-action: none;
	}
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		/* The floor's light fades out before the box ends. */
		mask-image:
			linear-gradient(transparent, #000 12%, #000 78%, transparent),
			linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent);
		mask-composite: intersect;
	}
	.failed {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 12px;
		color: var(--quiet);
	}
</style>
