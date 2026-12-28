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
		<circle cx="12" cy="12" r="3" />
		<path
			d="M10.40 5.08L10.66 2.49A9.6 9.6 0 0 1 13.34 2.49L13.60 5.08A7.1 7.1 0 0 1 15.76 5.98L17.78 4.33A9.6 9.6 0 0 1 19.67 6.22L18.02 8.24A7.1 7.1 0 0 1 18.92 10.40L21.51 10.66A9.6 9.6 0 0 1 21.51 13.34L18.92 13.60A7.1 7.1 0 0 1 18.02 15.76L19.67 17.78A9.6 9.6 0 0 1 17.78 19.67L15.76 18.02A7.1 7.1 0 0 1 13.60 18.92L13.34 21.51A9.6 9.6 0 0 1 10.66 21.51L10.40 18.92A7.1 7.1 0 0 1 8.24 18.02L6.22 19.67A9.6 9.6 0 0 1 4.33 17.78L5.98 15.76A7.1 7.1 0 0 1 5.08 13.60L2.49 13.34A9.6 9.6 0 0 1 2.49 10.66L5.08 10.40A7.1 7.1 0 0 1 5.98 8.24L4.33 6.22A9.6 9.6 0 0 1 6.22 4.33L8.24 5.98A7.1 7.1 0 0 1 10.40 5.08Z"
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
