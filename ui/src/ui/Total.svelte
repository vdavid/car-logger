<script lang="ts">
	import type { Live } from '../live.svelte';
	import { ageOf, number, odometer, tripKm } from '../logic/format';

	/** `small`: one line, where the consumption has the big number. */
	let { live, small = false }: { live: Live; small?: boolean } = $props();
	const reading = $derived(live.get('odometer_km'));
	const trip = $derived(tripKm(live.car?.trip?.startKm, reading));
	const note = $derived(
		ageOf(reading) ?? (trip === undefined ? undefined : `${number(trip)} km this trip`)
	);
</script>

{#if reading.kind !== 'missing' && reading.num !== undefined}
	<div class={{ small }}>
		<p class={['km', { old: reading.kind === 'old' }]}>
			{odometer(reading.num)}<span>km</span>
		</p>
		{#if note}<p class="note">{note}</p>{/if}
	</div>
{/if}

<style>
	.km {
		font-size: var(--total, 56px);
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.02em;
		white-space: nowrap;
	}
	span {
		margin-left: 8px;
		color: var(--quiet);
		font-size: 24px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.note {
		color: var(--quiet);
	}
	.small {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		height: 58px;
		padding-top: 10px;
	}
	.small .km {
		font-size: 32px;
		line-height: 1.2;
	}
	.small span {
		margin-left: 6px;
		font-size: 17px;
	}
</style>
