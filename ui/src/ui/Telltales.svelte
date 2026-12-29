<script lang="ts">
	import type { Lamp, Telltales } from '../logic/telltales';

	let { lit }: { lit: Telltales } = $props();
</script>

{#snippet arrow(side: 'left' | 'right')}
	<svg class={['arrow', side]} viewBox="0 0 32 28" role="img" aria-label="Turn signal {side}">
		<path d="M2 14 15 2v7h15v10H15v7z" />
	</svg>
{/snippet}

{#snippet symbol(lamp: Lamp)}
	{#if lamp === 'position'}
		<path d="M14 9a5 5 0 0 1 0 10zM18 9a5 5 0 0 0 0 10z" />
		<path d="M7 14H2M8 8.5 4 5.5M8 19.5l-4 3M25 14h5M24 8.5l4-3M24 19.5l4 3" />
	{:else if lamp === 'brake'}
		<circle cx="16" cy="14" r="8" />
		<path d="M14 18.2V9.8h2.6a2.4 2.4 0 0 1 0 4.9H14" />
		<path d="M6.3 5a13 13 0 0 0 0 18M25.7 5a13 13 0 0 1 0 18" />
	{:else if lamp === 'fog-rear'}
		<path d="M14 5h-1C6.5 5 4 9 4 14s2.5 9 9 9h1z" />
		<path d="M19 8h10M19 14h10M19 20h10M24 5c-2.5 3 2.5 6 0 9s2.5 6 0 9" />
	{:else}
		<path d="M18 5h1c6.5 0 9 4 9 9s-2.5 9-9 9h-1z" />
		{#if lamp === 'high'}
			<path d="M13 7H3M13 11.7H3M13 16.3H3M13 21H3" />
		{:else}
			<path d="M13 6 3 9M13 12 3 15M13 18 3 21" />
			{#if lamp === 'fog-front'}<path d="M8 4c-2.5 3 2.5 6 0 9.5s2.5 6.5 0 10" />{/if}
		{/if}
	{/if}
{/snippet}

<div class="row">
	{#if lit.left}{@render arrow('left')}{/if}
	{#if lit.right}{@render arrow('right')}{/if}
	<div class="lamps">
		{#each lit.lamps as { lamp, name, warn } (lamp)}
			<svg class={{ warn }} viewBox="0 0 32 28" role="img" aria-label={name}>
				{@render symbol(lamp)}
			</svg>
		{/each}
	</div>
</div>

<style>
	/* As high with nothing lit, so the speed under it stays where it is. */
	.row {
		position: relative;
		height: 36px;
	}
	.lamps {
		display: flex;
		justify-content: center;
		gap: 22px;
	}
	svg {
		width: 41px;
		height: 36px;
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.arrow {
		position: absolute;
		left: 0;
		fill: currentcolor;
	}
	.right {
		left: auto;
		right: 0;
		scale: -1 1;
	}
	@media (prefers-reduced-motion: no-preference) {
		.arrow {
			/* The pace of the 3D car's own. Both start with the signal. */
			animation: blink 700ms steps(1) infinite;
		}
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
</style>
