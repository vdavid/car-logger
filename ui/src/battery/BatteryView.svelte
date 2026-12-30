<script lang="ts">
	import { onMount } from 'svelte';
	import {
		ACESFilmicToneMapping,
		Box3,
		Color,
		DirectionalLight,
		PerspectiveCamera,
		PMREMGenerator,
		Raycaster,
		Scene,
		Vector2,
		Vector3,
		WebGLRenderer
	} from 'three';
	import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
	import { blockOf, loadBattery, type BatteryModel } from './model';

	interface Props {
		/** Millivolts from the middle, by block. Undefined leaves them all alike. */
		off?: number[];
		/** From 1. */
		selected: number;
		onselect: (block: number) => void;
	}
	let { off, selected, onselect }: Props = $props();

	let canvas = $state<HTMLCanvasElement>();
	let model = $state.raw<BatteryModel>();
	let failed = $state(false);
	let places = $state.raw<{ block: number; x: number; y: number }[]>([]);
	let redraw = () => {};

	const [dark, plain, light] = ['#36424d', '#8a98a3', '#eef4f7'].map((it) => new Color(it));
	const picked = new Color('#c3adff');
	/** So a battery with next to no difference doesn't look torn. */
	const leastRange = 20;

	$effect(() => {
		if (!model) return;
		const range = Math.max(leastRange, ...(off ?? []).map(Math.abs));
		for (const [block, { material }] of model.blocks) {
			const share = (off?.[block - 1] ?? 0) / range;
			material.color.copy(plain).lerp(share < 0 ? dark : light, Math.abs(share));
			if (block === selected) material.color.copy(picked);
		}
		redraw();
	});

	/** A context of its own, only while the page is open. It draws when something changed, and never by itself. */
	onMount(() => {
		if (!canvas) return;
		let renderer: WebGLRenderer;
		try {
			renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
		} catch {
			failed = true;
			return;
		}
		renderer.setPixelRatio(Math.min(2, devicePixelRatio));
		renderer.toneMapping = ACESFilmicToneMapping;
		const scene = new Scene();
		const generator = new PMREMGenerator(renderer);
		const room = generator.fromScene(new RoomEnvironment(), 0.04);
		scene.environment = room.texture;
		scene.environmentIntensity = 0.75;
		const key = new DirectionalLight('#ffffff', 1.6);
		key.position.set(1.5, 3, 2);
		scene.add(key);
		const camera = new PerspectiveCamera(24, 1, 0.05, 20);
		const middle = new Vector3(0, 0.15, 0);
		let turn = 0.95;
		let tilt = 0.5;
		let frame = 0;
		let gone = false;

		const draw = () => {
			frame = 0;
			if (gone || !model) return;
			const { clientWidth: width, clientHeight: height } = canvas!;
			if (!width || !height) return;
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			// All of its length fits, however narrow.
			const away =
				0.86 / Math.min(camera.aspect, 1.55) / Math.tan((camera.fov * Math.PI) / 360) / 2 + 0.2;
			camera.position
				.set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt))
				.multiplyScalar(away)
				.add(middle);
			camera.lookAt(middle);
			camera.updateProjectionMatrix();
			camera.updateMatrixWorld();
			renderer.render(scene, camera);
			// On the side that faces the viewer.
			const side = Math.sin(turn) >= 0 ? 1 : -1;
			places = [...model.blocks].map(([block, { node }]) => {
				const box = new Box3().setFromObject(node);
				const at = box.getCenter(new Vector3());
				at.x = side > 0 ? box.max.x : box.min.x;
				at.project(camera);
				return { block, x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height };
			});
		};
		redraw = () => {
			if (!frame) frame = requestAnimationFrame(draw);
		};
		loadBattery().then(
			(loaded) => {
				if (gone) return loaded.dispose();
				scene.add(loaded.group);
				model = loaded;
			},
			() => (failed = true)
		);
		const resized = new ResizeObserver(redraw);
		resized.observe(canvas);

		let from: { x: number; y: number; turn: number; tilt: number; moved: boolean } | undefined;
		const down = ({ clientX: x, clientY: y, pointerId }: PointerEvent) => {
			from = { x, y, turn, tilt, moved: false };
			canvas!.setPointerCapture(pointerId);
		};
		const move = ({ clientX, clientY }: PointerEvent) => {
			if (!from) return;
			const [x, y] = [clientX - from.x, clientY - from.y];
			if (Math.hypot(x, y) > 6) from.moved = true;
			if (!from.moved) return;
			turn = from.turn - x / 130;
			tilt = Math.min(1.35, Math.max(0.05, from.tilt + y / 200));
			redraw();
		};
		const up = ({ clientX, clientY }: PointerEvent) => {
			if (from && !from.moved && model) {
				const box = canvas!.getBoundingClientRect();
				const at = new Vector2(
					((clientX - box.left) / box.width) * 2 - 1,
					1 - ((clientY - box.top) / box.height) * 2
				);
				const ray = new Raycaster();
				ray.setFromCamera(at, camera);
				const block = blockOf(
					ray.intersectObjects([...model.blocks.values()].map((it) => it.node))[0]?.object ?? null
				);
				if (block) onselect(block);
			}
			from = undefined;
		};
		const cancel = () => (from = undefined);
		const lost = () => (failed = true);
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('pointerup', up);
		canvas.addEventListener('pointercancel', cancel);
		canvas.addEventListener('webglcontextlost', lost);
		return () => {
			gone = true;
			cancelAnimationFrame(frame);
			resized.disconnect();
			// First, or leaving would count as a loss.
			canvas!.removeEventListener('webglcontextlost', lost);
			model?.dispose();
			room.dispose();
			generator.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		};
	});
</script>

{#if !failed}
	<div class="battery" data-ready={places.length > 0}>
		<canvas bind:this={canvas} aria-hidden="true"></canvas>
		{#each places as { block, x, y } (block)}
			<span
				class={{ selected: block === selected }}
				style:left="{x}px"
				style:top="{y}px"
				aria-hidden="true"
			>
				{block}
			</span>
		{/each}
	</div>
{/if}

<style>
	.battery {
		position: relative;
		height: 260px;
		margin: 0 -8px;
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		/* Sideways turns it, and up or down still scrolls the page. */
		touch-action: pan-y;
	}
	span {
		position: absolute;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: rgb(11 13 16 / 78%);
		font-size: 14px;
		font-weight: 600;
		translate: -50% -50%;
		pointer-events: none;
	}
	.selected {
		background: var(--point);
		color: var(--page);
	}
	@media (orientation: landscape) {
		.battery {
			height: 230px;
		}
	}
</style>
