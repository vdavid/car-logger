<script lang="ts">
	import type { Live } from '../live.svelte';
	import { resultOf } from '../logic/consumption';
	import { number } from '../logic/format';
	import { scaleColor } from '../logic/fuel';
	import { distance, tripLength, type Trip } from '../logic/trips';
	import Icon from './Icon.svelte';

	/** The drive that's over, against the usual. A tap opens the rest of it. */
	let { live, trip, onopen }: { live: Live; trip: Trip; onopen: (id: string) => void } = $props();
	const result = $derived(resultOf(trip, live.trips));
	const km = $derived(tripLength(trip));
</script>

{#if result}
	<button onclick={() => onopen(trip.id)}>
		<Icon name="gas-station" />
		<span>
			{trip.running ? 'This trip' : 'Last trip'}{km === undefined
				? ''
				: `, ${distance(km).toLowerCase()}`}
			<small>
				{live.estimated ? 'Estimated. ' : ''}
				{result.usual ? `Usually ${number(result.usual.value, 1)}` : 'What made it so'}
			</small>
		</span>
		<b style:color={scaleColor(result.value, result.usual?.scale)}>
			{number(result.value, 1)}<small>l/100 km</small>
		</b>
		<Icon name="chevron-right" />
	</button>
{/if}

<style>
	button {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) auto 22px;
		align-items: center;
		gap: 0 12px;
		width: 100%;
		min-height: 68px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--quiet);
		font-weight: 400;
		text-align: left;
	}
	span small {
		display: block;
	}
	small {
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
	b {
		color: var(--ink);
		font-size: 34px;
		font-weight: 500;
		line-height: 1.1;
		white-space: nowrap;
	}
	b small {
		margin-left: 6px;
	}
</style>
