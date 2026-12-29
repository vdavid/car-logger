<script lang="ts">
	import type { Live } from '../live.svelte';
	import { resultOf, type Reason } from '../logic/consumption';
	import { number } from '../logic/format';
	import { scaleColor } from '../logic/fuel';
	import type { IconName } from '../logic/icons';
	import type { Trip } from '../logic/trips';
	import Row from './Row.svelte';

	let { live, trip }: { live: Live; trip: Trip } = $props();
	const result = $derived(resultOf(trip, live.trips));
	const rows: Record<Reason['what'], { label: string; icon: IconName }> = {
		'engine-off': { label: 'Engine off while moving', icon: 'engine-off' },
		braking: { label: 'Won back while slowing down', icon: 'arrow-back-up' },
		start: { label: 'Engine at the start', icon: 'temperature' },
		battery: { label: 'Battery', icon: 'battery-3' }
	};
	const effects = { less: 'Burned less', more: 'Burned more' };
</script>

{#if result}
	<section>
		<p class="number" style:color={scaleColor(result.value, result.usual?.scale)}>
			{number(result.value, 1)}<span>l/100 km</span>
		</p>
		<p class="quiet">
			{#if result.usual}
				Usual for such a trip: <b>{number(result.usual.value, 1)}</b>. Lowest:
				<b>{number(result.best!, 1)}</b>.
				<small>
					From {result.usual.count} trips about as long and as cold, with the same kind of start.
				</small>
			{:else}
				<small>No usual yet: it takes five trips about as long and as cold.</small>
			{/if}
			{#if live.car?.fuel?.checked === false}<small>
					Estimated, until two full tanks compared it with the pump.
				</small>{/if}
		</p>
	</section>
	<dl>
		{#each result.reasons as { what, value, note: words, effect } (what)}
			<Row {...rows[what]} {value}>
				{#snippet note()}
					{#if effect}<b class={effect}>{effects[effect]}{words ? ': ' : ''}</b>{/if}{words}
				{/snippet}
			</Row>
		{/each}
	</dl>
{/if}

<style>
	section {
		padding: 14px 0 18px;
	}
	.number {
		font-size: 44px;
		font-weight: 500;
		line-height: 1.15;
	}
	span {
		margin-left: 8px;
		color: var(--quiet);
		font-size: 20px;
		font-weight: 400;
	}
	.quiet {
		color: var(--quiet);
	}
	.quiet b {
		color: var(--ink);
		font-weight: 500;
	}
	small {
		display: block;
		font-size: 15px;
	}
	.less {
		color: var(--scale-low);
		font-weight: 500;
	}
	.more {
		color: var(--scale-high);
		font-weight: 500;
	}
</style>
