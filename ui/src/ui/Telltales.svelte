<script lang="ts">
	import { lampIcons } from '../logic/icons';
	import type { Telltales } from '../logic/telltales';
	import Icon from './Icon.svelte';

	let { lit }: { lit: Telltales } = $props();
</script>

{#snippet arrow(side: 'left' | 'right')}
	<span class={['arrow', side]}>
		<Icon name="arrow-big-{side}-filled" size={40} label="Turn signal {side}" />
	</span>
{/snippet}

<div class="row">
	{#if lit.left}{@render arrow('left')}{/if}
	{#if lit.right}{@render arrow('right')}{/if}
	<div class="lamps">
		{#each lit.lamps as { lamp, name, warn } (lamp)}
			<span class={{ warn }}><Icon {...lampIcons[lamp]} size={38} label={name} /></span>
		{/each}
	</div>
</div>

<style>
	/* As high with nothing lit, so the speed under it stays where it is. */
	.row {
		position: relative;
		height: 38px;
	}
	.lamps {
		display: flex;
		justify-content: center;
		gap: 22px;
	}
	.arrow {
		position: absolute;
		top: -1px;
		left: -4px;
	}
	.right {
		left: auto;
		right: -4px;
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
