<script lang="ts">
	import type { Live } from '../live.svelte';
	import { driveLine, headline, lastDrive, needsHim, roughLine } from '../logic/parked';
	import Notice from './Notice.svelte';
	import Row from './Row.svelte';
	import SpotMap from './SpotMap.svelte';
	import Tile from './Tile.svelte';
	import TripResult from './TripResult.svelte';
	import { tripConsumption } from '../logic/consumption';

	/** `map` is false where the screen shows the map somewhere else. */
	let { live, map, ontrip }: { live: Live; map: boolean; ontrip: (id: string) => void } = $props();
	const car = $derived(live.car!);
	const head = $derived(headline(car, live.trips, live.now));
	const spot = $derived(car.parked?.spot);
	const spotLine = $derived(
		spot
			? roughLine(spot.radiusM)
			: car.parked && car.location === 'on'
				? 'No parking spot noted this time'
				: undefined
	);
	const drive = $derived(lastDrive(live.trips));
	const line = $derived(drive && driveLine(drive, live.now));
	const values = $derived(
		[
			{ label: 'Hybrid battery', icon: 'battery-3' as const, reading: live.last('hv_soc_pct') },
			{ label: 'Fuel', icon: 'gas-station' as const, reading: live.last('fuel_pct') }
		].filter(({ reading }) => reading.kind !== 'missing')
	);
</script>

{#if needsHim(live.phase)}<Notice {live} />{/if}
{#if head}
	<section class="head">
		<div>
			<h2>{head.title}</h2>
			{#if head.note}<p>{head.note}</p>{/if}
			{#if spotLine}<p>{spotLine}</p>{/if}
		</div>
		{#if head.canLook}
			<button onclick={() => window.CarNative?.connect()}>Look for the car</button>
		{/if}
	</section>
{/if}
{#if map && spot}<div class={['map', { low: needsHim(live.phase) }]}><SpotMap {spot} /></div>{/if}
{#if values.length}
	<dl class="values">
		{#each values as { label, icon, reading } (label)}<Tile
				{label}
				{icon}
				{reading}
				unit="%"
			/>{/each}
	</dl>
{/if}
{#if drive && tripConsumption(drive) !== undefined}
	<TripResult {live} trip={drive} onopen={ontrip} />
{:else if line}
	<dl><Row label="Last trip" icon="route" value={line.value} note={line.note} /></dl>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		padding: 4px 0 14px;
	}
	h2 {
		font-size: 22px;
		font-weight: 600;
		line-height: 1.2;
	}
	p {
		color: var(--quiet);
		font-size: 15px;
	}
	button {
		padding: 0 14px;
		background: var(--line);
		color: var(--ink);
	}
	.map {
		height: 190px;
		margin-bottom: 4px;
	}
	/* Next to a message, so both fit. */
	.map.low {
		height: 140px;
	}
	.values {
		display: flex;
		gap: 14px 44px;
		padding: 12px 0;
	}
</style>
