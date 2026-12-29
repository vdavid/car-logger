<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { headerOverlap } from '../car/labels';
	import { placeNotes, type NoteWish } from '../logic/places';

	interface Props {
		/** Gets the size of the picture, which is where this lies. */
		make: (width: number, height: number) => NoteWish[];
	}
	let { make }: Props = $props();
	let width = $state(0);
	let height = $state(0);
	const sideways = new MediaQuery('orientation: landscape');
	const top = $derived(sideways.current ? headerOverlap : 0);
	const notes = $derived(
		width && height ? placeNotes(make(width, height), width, height, top) : []
	);
</script>

<!-- Words on the 3D car, at the places they're about. -->
<div bind:clientWidth={width} bind:clientHeight={height}>
	<svg>
		{#each notes as { place, name, text, unit, old, atX, atY, from } (place)}
			{#if from}
				<line x1={from.x} y1={from.y} x2={atX} y2={atY + (from.y > atY ? 12 : -12)} />
				<circle cx={from.x} cy={from.y} r="2.5" />
			{/if}
			{#if name}<text class="name" x={atX} y={atY - 24}>{name}</text>{/if}
			<text x={atX} y={atY} class={{ small: !unit, faded: old }}>
				{text}{#if unit}<tspan dx="4">{unit}</tspan>{/if}
			</text>
		{/each}
	</svg>
</div>

<style>
	div {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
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
		font-size: 19px;
		font-weight: 500;
		text-anchor: middle;
		dominant-baseline: central;
		paint-order: stroke;
		stroke: var(--page);
		stroke-width: 5px;
		stroke-linejoin: round;
	}
	.small {
		font-size: 16px;
	}
	tspan,
	.name {
		fill: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
	.faded {
		fill: var(--old);
	}
</style>
