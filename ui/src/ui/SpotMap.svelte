<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import type { Spot } from '../bridge';
	import { circle, tilesFor, zoomFor } from '../logic/map';

	let { spot }: { spot: Spot } = $props();
	let width = $state(0);
	let height = $state(0);
	const zoom = $derived(zoomFor(spot, height));
	const tiles = $derived(tilesFor(spot, zoom, width, height));
	const radius = $derived(circle(spot, zoom));

	/** In which round each tile came, or false. The app gets them only while they're on the screen, so offline there may be none. */
	const came = new SvelteMap<string, number | false>();
	const has = (path: string) => typeof came.get(path) === 'number';
	const anyMap = $derived(tiles.some(({ path }) => has(path)));
	const settled = $derived(tiles.length > 0 && tiles.every(({ path }) => came.has(path)));
	const missing = $derived(tiles.some(({ path }) => came.get(path) === false));

	/** Whatever is missing gets another try now and then, while somebody looks. */
	let round = $state(0);
	$effect(() => {
		if (!missing) return;
		const timer = setInterval(() => {
			if (!document.hidden) round++;
		}, 30_000);
		return () => clearInterval(timer);
	});
</script>

<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
	<button
		class="walk"
		aria-label="Walking directions to the car"
		onclick={() => window.CarNative?.openDirections()}
	>
		<span class="tiles">
			{#each tiles as { path, left, top } (path)}
				<img
					src="{path}?{has(path) ? came.get(path) : round}"
					alt=""
					draggable="false"
					class={{ came: has(path) }}
					style:left="{left}px"
					style:top="{top}px"
					onload={() => came.set(path, round)}
					onerror={() => came.set(path, false)}
				/>
			{/each}
		</span>
		{#if radius > 16}
			<i class="circle" style:width="{2 * radius}px" style:height="{2 * radius}px"></i>
		{/if}
		<i class="pin"></i>
		{#if settled && !anyMap}<span class="none">No map right now</span>{/if}
		<span class="label">Walk there</span>
	</button>
	{#if anyMap}
		<button class="credit" onclick={() => window.CarNative?.openMapCredit()}>
			© OpenStreetMap contributors
		</button>
	{/if}
</div>

<style>
	.map {
		position: relative;
		height: 100%;
		border-radius: 10px;
		background: var(--raised);
		overflow: hidden;
	}
	.walk {
		position: absolute;
		inset: 0;
		width: 100%;
		padding: 0;
		border-radius: 10px;
		background: none;
		color: var(--ink);
	}
	/* The map is made for daylight. Turned around, with its hues turned back, water stays blue. */
	.tiles {
		position: absolute;
		inset: 0;
		filter: invert(1) hue-rotate(180deg) saturate(0.8) brightness(1.15) contrast(0.75);
	}
	img {
		position: absolute;
		width: 256px;
		height: 256px;
		visibility: hidden;
	}
	img.came {
		visibility: visible;
	}
	.pin,
	.circle {
		position: absolute;
		top: 50%;
		left: 50%;
		border-radius: 50%;
		translate: -50% -50%;
	}
	.pin {
		width: 20px;
		height: 20px;
		border: 4px solid var(--page);
		background: var(--ink);
		box-shadow: 0 0 0 2px var(--ink);
	}
	.circle {
		border: 2px solid var(--ink);
		background: rgb(243 245 246 / 0.14);
	}
	.none {
		position: absolute;
		inset: 16px 16px auto;
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
	.label {
		position: absolute;
		bottom: 10px;
		left: 10px;
		padding: 6px 14px;
		border-radius: 8px;
		background: var(--page);
		font-size: 16px;
	}
	.credit {
		position: absolute;
		right: 0;
		bottom: 0;
		min-height: 0;
		padding: 5px 8px;
		border-radius: 8px 0 0;
		background: var(--page);
		color: var(--ink);
		font-size: 12px;
		font-weight: 400;
	}
</style>
