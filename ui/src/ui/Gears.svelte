<script lang="ts">
	import type { Reading } from '../logic/reading';
	import { gears, parkOrNeutral } from '../logic/telltales';

	let { gear }: { gear: Reading } = $props();
	const text = $derived(gear.kind === 'missing' ? undefined : gear.text);
	const either = $derived(text === parkOrNeutral);
	const current = $derived(either ? ['P', 'N'] : gears.filter((name) => name === text));
</script>

{#if current.length}
	<p role="img" aria-label="Gear {current.join(' or ')}">
		{#each gears as name (name)}
			<span class={{ current: current.includes(name), either, faded: gear.kind === 'old' }}>
				{name}
			</span>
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
	/* A source may be unable to tell two gears apart. */
	.current.either {
		font-size: 23px;
	}
	.current.faded {
		color: var(--old);
	}
</style>
