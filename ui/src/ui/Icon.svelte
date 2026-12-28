<script lang="ts">
	import type { ScreenName } from '../logic/navigate';

	let { name }: { name: ScreenName | 'cog' | 'back' } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true">
	{#if name === 'drive'}
		<circle cx="12" cy="12" r="9" />
		<circle cx="12" cy="12" r="2.2" />
		<path d="M3.2 10.4c5-1.9 12.6-1.9 17.6 0M10.6 13.8 8 20M13.4 13.8 16 20" />
	{:else if name === 'car'}
		<path
			d="M3 17v-3.6l2-1.2 1.6-4.3A2.4 2.4 0 0 1 8.9 6.3h6.2a2.4 2.4 0 0 1 2.3 1.6l1.6 4.3 2 1.2V17zM5 12.2h14M6 17v1.8M18 17v1.8M6.5 14.6h1.4M16.1 14.6h1.4"
		/>
	{:else if name === 'energy'}
		<path d="M13.4 2.8 5 13.6h6.2L10.4 21.2 19 10.4h-6.3z" />
	{:else if name === 'trips'}
		<circle cx="6" cy="18.2" r="2.2" />
		<circle cx="18" cy="5.8" r="2.2" />
		<path d="M8.2 18.2h7.4a3.1 3.1 0 0 0 0-6.2H8.4a3.1 3.1 0 0 1 0-6.2h7.4" />
	{:else if name === 'service'}
		<path
			d="M20.4 7.2a5.2 5.2 0 0 1-6.9 6.1l-6.4 6.4a2 2 0 0 1-2.8-2.8l6.4-6.4a5.2 5.2 0 0 1 6.1-6.9l-3 3 .6 2.6 2.6.6z"
		/>
	{:else if name === 'cog'}
		<circle cx="12" cy="12" r="3.2" />
		<path
			d="M10.3 2.5h3.4l.5 2.7 1.9.8 2.3-1.6 2.4 2.4-1.6 2.3.8 1.9 2.7.5v3.4l-2.7.5-.8 1.9 1.6 2.3-2.4 2.4-2.3-1.6-1.9.8-.5 2.7h-3.4l-.5-2.7-1.9-.8-2.3 1.6-2.4-2.4 1.6-2.3-.8-1.9-2.7-.5v-3.4l2.7-.5.8-1.9-1.6-2.3 2.4-2.4 2.3 1.6 1.9-.8z"
			transform="translate(1.2 1.08) scale(.9)"
		/>
	{:else}
		<path d="M15 5l-7 7 7 7" />
	{/if}
</svg>

<style>
	svg {
		display: block;
		width: 26px;
		height: 26px;
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
