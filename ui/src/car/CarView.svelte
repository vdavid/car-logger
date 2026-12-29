<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { openings, type Openness, type OpeningNode } from '../logic/doors';
	import type { LivingCar } from '../logic/living';
	import { cabinView, drivingView, energyView, viewOf } from './camera';
	import type { EnergyPicture } from './hybrid';
	import { placeLabels, type Anchor, type Label } from './labels';
	import type { Places } from './places';
	import type { CarScene, ModelCredit } from './scene';

	export type Pose = 'drive' | 'car' | 'cabin' | 'energy';

	interface Props {
		pose: Pose;
		/** Off the road only, a button may show. */
		driving: boolean;
		doors: Record<OpeningNode, Openness>;
		/** What the sensors say about lamps, windows, belts, and the rest. */
		state: LivingCar;
		energy: EnergyPicture;
		/** The light on the floor. */
		floor?: string;
		credit: ModelCredit | null;
		/** Where wheels, doors, windows, and seats are in the picture, for labels. */
		places?: Places;
	}
	let {
		pose: givenPose,
		driving,
		doors,
		state: living,
		energy,
		floor,
		credit = $bindable(),
		places = $bindable({})
	}: Props = $props();

	let box: HTMLDivElement;
	let scene = $state.raw<CarScene | null>(null);
	let failed = $state(false);
	/** A lost canvas can't be used again, so each attempt gets a new one. */
	let attempt = $state(0);
	let losses = 0;
	/** Energy: a tap moves the camera to the front, and back. */
	let near = $state(false);
	let wide = $state(false);
	let labels = $state.raw<Label[]>([]);
	/** In no screen right now, so there's nothing to draw. */
	let away = true;

	/** From `ui/.env.local`. The dev server needs `&plate` too, so screenshots stay blank unless asked. */
	const plate =
		import.meta.env.DEV && !new URLSearchParams(location.search).has('plate')
			? ''
			: (import.meta.env.VITE_PLATE ?? '');
	/**
	 * For stills in the dev server: `&t=8` holds blinking and wiping still too, `&pose=cabin` picks a pose, and
	 * `&view=145,12` looks from there, in degrees.
	 */
	const query = new URLSearchParams(import.meta.env.DEV ? location.search : '');
	const held = query.get('t');
	const wantedView = query
		.get('view')
		?.split(',')
		.map((d) => (Number(d) * Math.PI) / 180);

	const reduced = () => prefersReducedMotion.current;
	const calm = () => driving || reduced();
	const pose = $derived((query.get('pose') as Pose | null) ?? givenPose);
	const usual = $derived(
		pose === 'drive'
			? drivingView
			: pose === 'car'
				? viewOf(doors)
				: pose === 'cabin'
					? cabinView(wide)
					: energyView(near, wide)
	);
	const home = $derived(
		wantedView ? { ...usual, azimuth: wantedView[0], elevation: wantedView[1] } : usual
	);
	const name = (anchors: Anchor[]) =>
		(labels = placeLabels(anchors, box.clientWidth, box.clientHeight));

	/** For the screens: `{@attach host}` puts the one car there. Moving the canvas keeps its WebGL context. */
	export function host(slot: HTMLElement) {
		slot.append(box);
		away = false;
		untrack(measure);
		untrack(show);
		if (!untrack(reduced)) box.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
		return () => {
			// The next screen may have taken it already.
			if (box.parentNode !== slot) return;
			box.remove();
			away = true;
			untrack(show);
		};
	}
	const show = () => scene?.setVisible(!document.hidden && !away);
	function measure() {
		if (!box.clientWidth) return;
		wide = box.clientWidth > box.clientHeight * 1.15;
		scene?.setSize(box.clientWidth, box.clientHeight);
	}

	function start(canvas: HTMLCanvasElement) {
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
					signal: abort.signal,
					onmove: name,
					onplaces: (next) => (places = next),
					hold: held === null ? undefined : Number(held)
				});
				if (abort.signal.aborted) return made.dispose();
				credit = made.credit;
				scene = made;
				measure();
				show();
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

	// Keys, not the objects: a new state comes five times a second, and most change nothing here.
	const doorsKey = $derived(openings.map(({ node }) => doors[node]).join());
	const homeKey = $derived(JSON.stringify(home));
	const energyKey = $derived(JSON.stringify(energy));
	// The wheels turn where there's time to look at them.
	const life = $derived(pose === 'car' ? living : { ...living, steering: 0 });
	const lifeKey = $derived(JSON.stringify(life));
	$effect(() => {
		void doorsKey;
		scene?.setDoors(
			untrack(() => doors),
			untrack(calm)
		);
	});
	$effect(() => {
		void lifeKey;
		scene?.setLiving(
			untrack(() => life),
			untrack(calm),
			reduced()
		);
	});
	$effect(() => scene?.setCabin(pose === 'cabin', untrack(reduced)));
	$effect(() => {
		scene?.setLook(pose === 'energy' ? 'glass' : 'painted');
		if (pose !== 'energy') near = false;
	});
	$effect(() => {
		void homeKey;
		void pose;
		scene?.setView(
			untrack(() => home),
			reduced()
		);
	});
	$effect(() => {
		void energyKey;
		scene?.setEnergy(
			untrack(() => energy),
			reduced()
		);
	});
	$effect(() => scene?.setFloor(floor));

	onMount(() => {
		const resize = new ResizeObserver(measure);
		resize.observe(box);
		document.addEventListener('visibilitychange', show);
		return () => {
			resize.disconnect();
			document.removeEventListener('visibilitychange', show);
		};
	});

	let finger: { id: number; x: number; y: number; moved: number } | null = null;
	function down(event: PointerEvent) {
		if (finger) return;
		finger = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
		box.setPointerCapture(event.pointerId);
	}
	function move(event: PointerEvent) {
		if (finger?.id !== event.pointerId) return;
		const [dx, dy] = [event.clientX - finger.x, event.clientY - finger.y];
		const moved = finger.moved + Math.hypot(dx, dy);
		finger = { id: event.pointerId, x: event.clientX, y: event.clientY, moved };
		// A finger on a shaking phone never holds quite still.
		if (moved > 10) scene?.turn(dx, dy);
	}
	function up(event: PointerEvent) {
		if (finger?.id !== event.pointerId) return;
		if (event.type === 'pointerup' && finger.moved <= 10 && pose === 'energy') near = !near;
		finger = null;
	}
</script>

<!-- Its place in the page until a screen takes it. -->
<div hidden>
	<div
		class={['car', pose]}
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
				<canvas {@attach start}></canvas>
			{/key}
			{#if pose === 'energy'}
				<svg class="lines" aria-hidden="true">
					{#each labels as { text, x, y, atX, atY } (text)}
						<line x1={x} y1={y} x2={atX} y2={atY + (y > atY ? 11 : -11)} />
						<circle cx={x} cy={y} r="2" />
						<text x={atX} y={atY}>{text}</text>
					{/each}
				</svg>
			{/if}
		{/if}
	</div>
</div>

<style>
	.car {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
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
	.energy canvas {
		mask-image:
			linear-gradient(transparent, #000 6%, #000 90%, transparent),
			linear-gradient(90deg, #000 90%, transparent);
	}
	.lines {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	line {
		stroke: var(--quiet);
		stroke-opacity: 0.7;
	}
	circle {
		fill: var(--ink);
	}
	text {
		fill: var(--ink);
		font-size: 15px;
		text-anchor: middle;
		dominant-baseline: central;
		paint-order: stroke;
		stroke: var(--page);
		stroke-width: 4px;
		stroke-linejoin: round;
	}
	.failed {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 12px;
		color: var(--quiet);
		text-align: center;
	}
</style>
