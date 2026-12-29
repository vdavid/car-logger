<script lang="ts">
	import type { Reading } from '../logic/reading';
	import { gears } from '../logic/telltales';

	let { gear }: { gear: Reading } = $props();
	const current = $derived(gear.kind === 'missing' ? undefined : gear.text);
</script>

{#if current && gears.includes(current)}
	<p role="img" aria-label="Gear {current}">
		{#each gears as name (name)}
			<span class={{ current: name === current, faded: gear.kind === 'old' }}>{name}</span>
		{/each}
	</p>
{/if}

<style>
	p {
		display: grid;
		grid-auto-rows: 1fr;
		align-self: stretch;
		justify-items: center;
		width: 40px;
		margin-left: auto;
		color: #4b535b;
		font-size: 23px;
		font-weight: 500;
		line-height: 1;
	}
	span {
		display: grid;
		place-items: center;
	}
	.current {
		color: var(--ink);
		font-size: 34px;
		font-weight: 600;
	}
	.current.faded {
		color: var(--old);
	}
</style>
