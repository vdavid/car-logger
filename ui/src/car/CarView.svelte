<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { openings, type Openness, type OpeningNode } from '../logic/doors';
	import type { Picture } from '../logic/guide';
	import type { LivingCar } from '../logic/living';
	import type { Road } from '../logic/road';
	import type { Drivetrain } from '../logic/drivetrain';
	import { cabinView, drivetrainView, drivingView, energyView, roadView, viewOf } from './camera';
	import type { EnergyPicture } from './hybrid';
	import { headerOverlap, placeLabels, type Anchor } from './labels';
	import type { CarScene, Pose } from './scene';
	import { createDetailedScene, detailed } from './detailed';

	interface Props {
		pose: Pose;
		/** Off the road only, a button may show. */
		driving: boolean;
		doors: Record<OpeningNode, Openness>;
		/** What the sensors say about lamps, windows, belts, and the rest. */
		state: LivingCar;
		/** Lane lines and the car ahead, for Drive's road view. */
		road: Road;
		/** Drive looks down the road, and not just at the car. */
		far: boolean;
		energy: EnergyPicture;
		/** What the shafts do right now, and whether Energy shows only them. Only the detailed car has any. */
		drivetrain: Drivetrain;
		alone: boolean;
		/** A maintenance guide's step, in the pose `guide`. */
		guide?: Picture;
		/** The light on the floor. */
		floor?: string;
		/** Behind the names of Energy's parts, which then show unlit too: `{ Motor: '52 °C' }`. */
		notes: Record<string, string>;
		/** Where things are in the picture, whenever that changes. On Energy, it's the parts whose names show. */
		onplaces: (anchors: Anchor[]) => void;
	}
	let {
		pose: givenPose,
		driving,
		doors,
		state: living,
		road,
		far,
		energy,
		drivetrain,
		alone = $bindable(),
		guide,
		floor,
		notes,
		onplaces
	}: Props = $props();

	/**
	 * For stills in the dev server: `&t=8` holds blinking and wiping still too, `&pose=cabin` picks a pose, and
	 * `&view=145,12` looks from there, in degrees.
	 */
	const query = new URLSearchParams(import.meta.env.DEV ? location.search : '');
	const pose = $derived((query.get('pose') as Pose | null) ?? givenPose);

	let box: HTMLDivElement;
	let scene = $state.raw<CarScene | null>(null);
	let failed = $state(false);
	/** A lost canvas can't be used again, so each attempt gets a new one. */
	let attempt = $state(0);
	let losses = 0;
	/** The detailed car failed. */
	let plain = false;
	/** Energy: a tap moves the camera to the front, and back. */
	let near = $state(false);
	let wide = $state(false);
	let anchors = $state.raw<Anchor[]>([]);
	/** The pose that `anchors` are from. A new one's names come with its first frame. */
	let drawn = $state<Pose>();
	/** A guide only: something in the picture is only about there. */
	let approximate = $state(false);
	/** Changes with the box, in the same go as `anchors`. */
	let size = $state.raw({ width: 0, height: 0, top: 0 });
	const labels = $derived(
		drawn !== pose || (pose !== 'energy' && pose !== 'guide')
			? []
			: placeLabels(
					anchors
						.filter(({ text, lit }) => pose === 'guide' || lit || notes[text])
						.map((part) => ({
							...part,
							part: part.text,
							text: [part.text, pose === 'energy' && notes[part.text]].filter(Boolean).join(' ')
						})),
					size.width,
					size.height - (pose === 'guide' && approximate ? 20 : 0),
					size.top
				)
	);
	$effect(() => {
		const places =
			pose === 'energy'
				? labels.map((label) => ({ ...label, text: label.part }))
				: pose === 'guide'
					? []
					: anchors;
		untrack(() => onplaces(places));
	});
	/** In no screen right now, so there's nothing to draw. */
	let away = true;

	/** From `ui/.env.local`. The dev server needs `&plate` too, so screenshots stay blank unless asked. */
	const plate =
		import.meta.env.DEV && !new URLSearchParams(location.search).has('plate')
			? ''
			: (import.meta.env.VITE_PLATE ?? '');
	const held = query.get('t');
	const wantedView = query
		.get('view')
		?.split(',')
		.map((d) => (Number(d) * Math.PI) / 180);

	/** Around the car, and up from it. */
	/** In a guide, the car shows what the step is about, and not what its sensors say. */
	const asleep: LivingCar = {
		windows: {},
		lamps: {},
		turn: 'off',
		seats: {},
		wipers: { front: false, rear: false },
		steering: 0
	};
	const swingMs = 1200;
	const viewMs = 1500;
	const reduced = () => prefersReducedMotion.current;
	const calm = () => driving || reduced();
	const usual = $derived(
		pose === 'drive'
			? far
				? roadView
				: drivingView
			: pose === 'car'
				? viewOf(doors, living.windows)
				: pose === 'cabin'
					? cabinView(wide)
					: alone && detailed
						? drivetrainView
						: energyView(near, wide)
	);
	const home = $derived(
		wantedView ? { ...usual, azimuth: wantedView[0], elevation: wantedView[1] } : usual
	);
	/** For the screens: `{@attach host}` puts the one car there. Moving the canvas keeps its WebGL context. */
	export function host(slot: HTMLElement) {
		const [before, now] = [hosted, untrack(() => pose)];
		const from = box.isConnected && box.clientWidth ? box.getBoundingClientRect() : place;
		// Between Car and Drive the camera swings around the car, and the picture slides along: one move.
		const outside = (pose: Pose | undefined) =>
			pose === 'drive' || pose === 'car' || pose === 'cabin';
		const swings =
			before !== now &&
			outside(before) &&
			outside(now) &&
			performance.now() - leftAt < 100 &&
			!!from &&
			!!scene &&
			!untrack(reduced);
		slot.append(box);
		away = false;
		hosted = now;
		leftAt = Infinity;
		// Before the picture gets its new size, so it starts out as it was.
		if (swings)
			scene?.setView(
				untrack(() => home),
				false,
				swingMs
			);
		untrack(() => measure(swings));
		untrack(show);
		if (swings && from) {
			const to = box.getBoundingClientRect();
			const [dx, dy] = [
				from.x + from.width / 2 - to.x - to.width / 2,
				from.y + from.height / 2 - to.y - to.height / 2
			];
			// Behind the numbers, which stand in their place from the first frame.
			box.animate(
				{ translate: [`${dx}px ${dy}px`, '0 0'], zIndex: [-1, -1] },
				{ duration: swingMs, easing: 'cubic-bezier(0.5, 0, 0.5, 1)' }
			);
		} else if (!untrack(reduced))
			box.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
		return () => {
			leftAt = performance.now();
			// The next screen may have taken it already.
			if (box.parentNode !== slot) return;
			box.remove();
			away = true;
			untrack(show);
		};
	}
	/** The pose in the last screen that had the car, when it left, and where it was. */
	let hosted: Pose | undefined;
	let leftAt = -Infinity;
	let place: DOMRect | undefined;
	const show = () => {
		const seen = !document.hidden && !away;
		scene?.setVisible(seen);
		clearTimeout(leaving);
		if (seen) dropped = false;
		else leaving = window.setTimeout(() => (dropped = true), sleepsAfter);
	};
	/** Not looked at for a while, all of it goes: a car takes a lot of memory. It comes back in a second or two. */
	let dropped = $state(false);
	let leaving = 0;
	const sleepsAfter = 3 * 60_000;
	function measure(same = false) {
		if (!box.clientWidth) return;
		wide = box.clientWidth > box.clientHeight * 1.15;
		const top = innerWidth > innerHeight ? headerOverlap : 0;
		size = { width: box.clientWidth, height: box.clientHeight, top };
		scene?.setSize(box.clientWidth, box.clientHeight, same);
		if (!same) place = box.getBoundingClientRect();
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
				// The box around it isn't bound yet.
				await tick();
				if (abort.signal.aborted) return;
				const options = {
					canvas,
					pose: untrack(() => pose),
					plate,
					view: home,
					width: box.clientWidth,
					height: box.clientHeight,
					signal: abort.signal,
					onmove: (next: Anchor[], about: boolean) => {
						approximate = about;
						anchors = next;
						drawn = untrack(() => pose);
					},
					hold: held === null ? undefined : Number(held)
				};
				made =
					detailed && !plain
						? await createDetailedScene(options)
						: await (await import('./scene')).createCarScene(options);
				if (abort.signal.aborted) return made.dispose();
				scene = made;
				measure();
				show();
			} catch (error) {
				if (abort.signal.aborted) return;
				console.error(error);
				// The plain car needs less, so it may still work. Its canvas has to be a new one.
				if (detailed && !plain) {
					plain = true;
					attempt++;
				} else failed = true;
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
	const life = $derived(
		pose === 'car' ? living : pose === 'guide' ? asleep : { ...living, steering: 0 }
	);
	const lifeKey = $derived(JSON.stringify(life));
	const guideKey = $derived(pose === 'guide' ? JSON.stringify(guide) : '');
	// Before all else, since it decides what gets loaded.
	$effect(() => scene?.setPose?.(pose));
	const drivetrainKey = $derived(JSON.stringify(drivetrain));
	$effect(() => {
		void drivetrainKey;
		scene?.setDrivetrain?.(
			untrack(() => drivetrain),
			alone && pose === 'energy',
			reduced()
		);
	});
	// First, since a guide decides about everything that the next ones set, until it's over.
	$effect(() => {
		void guideKey;
		scene?.setGuide(
			untrack(() => (pose === 'guide' && guide) || null),
			wide,
			reduced()
		);
	});
	$effect(() => {
		void doorsKey;
		if (pose === 'guide') return;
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
	$effect(() => {
		if (pose !== 'guide') scene?.setCabin(pose === 'cabin', untrack(reduced));
	});
	$effect(() => {
		scene?.setLook(pose === 'energy' ? 'glass' : 'painted');
		if (pose !== 'energy') near = false;
	});
	$effect(() => {
		void homeKey;
		if (pose === 'guide') {
			viewed = pose;
			return;
		}
		// Between Drive's two views it's slow, since nobody asked for it.
		const slow = pose === 'drive' && viewed === 'drive' ? viewMs : undefined;
		scene?.setView(
			untrack(() => home),
			reduced(),
			slow
		);
		viewed = pose;
	});
	let viewed: Pose | undefined;
	const roadKey = $derived(JSON.stringify(road));
	$effect(() => {
		void roadKey;
		scene?.setRoad(
			untrack(() => road),
			pose === 'drive' && far,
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
		const resize = new ResizeObserver(() => measure());
		resize.observe(box);
		document.addEventListener('visibilitychange', show);
		return () => {
			resize.disconnect();
			clearTimeout(leaving);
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
		if (event.type === 'pointerup' && finger.moved <= 10 && pose === 'energy') {
			// The plain car has nothing that turns, so it only comes closer.
			if (detailed) alone = !alone;
			else near = !near;
		}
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
			{#if !dropped}
				{#key attempt}
					<canvas {@attach start}></canvas>
				{/key}
			{/if}
			{#if labels.length}
				<svg class="lines" aria-hidden="true">
					{#each labels as { text, part, kind, to, atX, atY }, i (part + i)}
						<line x1={to!.x} y1={to!.y} x2={atX} y2={atY + (to!.y > atY ? 11 : -11)} />
						<circle cx={to!.x} cy={to!.y} r="2" />
						<text class={kind} x={atX} y={atY}>{text}</text>
					{/each}
				</svg>
			{/if}
			{#if pose === 'guide' && drawn === pose && approximate}
				<p class="about">The place is approximate</p>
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
	/* On the road, the car stands lower. */
	.drive canvas {
		mask-image:
			linear-gradient(transparent, #000 5%, #000 88%, transparent),
			linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent);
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
	.other {
		fill: var(--quiet);
	}
	.wrong {
		fill: var(--warn);
		font-weight: 600;
	}
	.mark {
		font-size: 14px;
		font-weight: 600;
	}
	.about {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		color: var(--quiet);
		font-size: 14px;
		text-align: center;
		pointer-events: none;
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
