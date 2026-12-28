<script lang="ts">
	import type { Live } from '../live.svelte';
	import { ageOf, number, odometer, tripKm } from '../logic/format';

	let { live }: { live: Live } = $props();
	const reading = $derived(live.get('odometer_km'));
	const trip = $derived(tripKm(live.car?.trip?.startKm, reading));
	const note = $derived(
		ageOf(reading) ?? (trip === undefined ? undefined : `${number(trip)} km this trip`)
	);
</script>

{#if reading.kind !== 'missing' && reading.num !== undefined}
	<p class={['km', { old: reading.kind === 'old' }]}>
		{odometer(reading.num)}<span>km</span>
	</p>
	{#if note}<p class="note">{note}</p>{/if}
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
</style>
