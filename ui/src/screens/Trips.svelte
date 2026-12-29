<script lang="ts">
	import type { Live } from '../live.svelte';
	import { number } from '../logic/format';
	import {
		byDay,
		clockSpan,
		dayName,
		distance,
		duration,
		electricShare,
		tripLength,
		tripTime,
		week,
		type Trip
	} from '../logic/trips';
	import { consumptionText, copyAge, hasFuel } from '../logic/crm';
	import Fuel from '../ui/Fuel.svelte';
	import Segments from '../ui/Segments.svelte';
	import Icon from '../ui/Icon.svelte';
	import Row from '../ui/Row.svelte';
	import Verdict from '../ui/Verdict.svelte';
	import { tripConsumption } from '../logic/consumption';

	interface Props {
		live: Live;
		opened: string | null;
		/** Takes the cost per km apart. */
		oncosts: (currency: string) => void;
	}
	let { live, opened = $bindable(), oncosts }: Props = $props();
	const trips = $derived(live.trips);
	const days = $derived(byDay(trips, live.now));
	const summary = $derived(week(trips, live.now));
	/** On its side there's room for details from the start, so they show the newest. */
	const trip = $derived(trips.find(({ id }) => id === opened) ?? trips[0]);

	/** Only with a connected CRM, and never on the road: nothing asks for a tap there. */
	const canSwitch = $derived(hasFuel(live.records) && !live.driving);
	let wanted = $state<'trips' | 'fuel'>('trips');
	const view = $derived(canSwitch ? wanted : 'trips');
	function show(name: 'trips' | 'fuel') {
		wanted = name;
		opened = null; // Or Android's Back would close a trip that's out of sight.
	}

	/** The consumption's own rows say these better. */
	const explained = $derived(trip !== undefined && tripConsumption(trip) !== undefined);

	const lengthOf = (trip: Trip) => {
		const km = tripLength(trip);
		return km === undefined ? undefined : distance(km);
	};
	const timeOf = (trip: Trip) => {
		const time = tripTime(trip, live.now);
		return time === undefined ? undefined : duration(time);
	};
</script>

{#snippet share(percent: number)}
	<span class="share" aria-hidden="true"><i style:width="{percent}%"></i></span>
{/snippet}

<div class={['screen', { open: opened }]}>
	{#if canSwitch}
		<div class="switch">
			<Segments
				options={[
					{ value: 'trips', label: 'Trips', icon: 'route' },
					{ value: 'fuel', label: 'Fuel', icon: 'gas-station' }
				]}
				chosen={view}
				onchoose={show}
			/>
		</div>
	{/if}
	{#if view === 'fuel' && live.records}
		<Fuel
			car={live.records}
			tank={live.tank}
			season={live.season}
			estimated={live.estimated}
			age={copyAge(live.crm, live.now)}
			{oncosts}
		/>
	{:else}
		<div class={['trips', { open: opened }]}>
			<div class="list">
				{#if !trips.length}
					<div class="empty">
						<h1>No trips yet</h1>
						<p>Take the car for a spin, and the trip shows up here.</p>
					</div>
				{:else}
					{#if summary.km !== undefined}
						<section class="week">
							<h1>{number(Math.floor(summary.km))}<span>km</span></h1>
							<p>
								in the last seven days{summary.electric === undefined
									? ''
									: `, ${summary.electric}% electric`}
							</p>
						</section>
					{/if}
					{#each days as day (day.name)}
						<h2>{day.name}</h2>
						{#each day.trips as item (item.id)}
							{const electric = $derived(electricShare(item))}
							{const burned = $derived(tripConsumption(item))}
							<button
								class={['trip', { chosen: item === trip }]}
								onclick={() => (opened = item.id)}
							>
								<span class="length">
									{lengthOf(item) ?? 'Length unknown'}
									{#if item.running}<em>Now</em>{/if}
								</span>
								<span class="when">
									{clockSpan(item)}{timeOf(item)
										? `, ${timeOf(item)}`
										: ''}{#if burned !== undefined},
										<span class="burned">
											{live.estimated ? 'estimated ' : ''}{consumptionText(burned)}
										</span>{/if}
								</span>
								{#if electric !== undefined}
									<span class="electric">{electric}%{@render share(electric)}</span>
								{/if}
							</button>
						{/each}
					{/each}
				{/if}
			</div>

			{#if trip}
				{const electric = $derived(electricShare(trip))}
				<article>
					<button class="back" onclick={() => (opened = null)}>
						<Icon name="chevron-left" size={26} />Trips
					</button>
					<p class="day">{dayName(trip.startedAt, live.now)}, {clockSpan(trip).toLowerCase()}</p>
					<h1>{lengthOf(trip) ?? timeOf(trip) ?? 'Trip'}</h1>
					<Verdict {live} {trip} />
					{#if electric !== undefined && !explained}
						<div class="split">
							<p><b>{electric}%</b> with the engine off</p>
							{@render share(electric)}
						</div>
					{/if}
					<dl>
						{#if timeOf(trip)}<Row label="Duration" icon="clock" value={timeOf(trip)!} />{/if}
						{#if trip.movingMs > 0}<Row
								label="Moving"
								icon="steering-wheel"
								value={duration(trip.movingMs)}
							/>{/if}
						{#if trip.maxKmh}<Row
								label="Top speed"
								icon="gauge"
								value="{number(trip.maxKmh)} km/h"
							/>{/if}
						{#if trip.fuelL !== undefined}<Row
								label="Fuel"
								icon="gas-station"
								value="{number(trip.fuelL, 1)} l"
							/>{/if}
						{#if !explained && trip.socStart !== undefined && trip.socEnd !== undefined}
							<Row
								label={trip.running ? 'Battery so far' : 'Battery'}
								icon="battery-3"
								value="{number(trip.socStart)}% to {number(trip.socEnd)}%"
							/>
						{/if}
						{#if trip.startKm !== undefined}
							<Row
								label="Total at the start"
								icon="road"
								value="{number(Math.floor(trip.startKm))} km"
							/>
						{/if}
					</dl>
				</article>
			{/if}
		</div>
	{/if}
</div>

<style>
	.screen {
		display: grid;
		height: 100%;
		grid-template: 'switch' auto 'view' minmax(0, 1fr) / minmax(0, 1fr);
	}
	.trips {
		grid-area: view;
	}
	.switch {
		grid-area: switch;
		margin-bottom: 20px;
	}
	.open .switch {
		display: none;
	}
	.open .list,
	.trips:not(.open) article {
		display: none;
	}
	.week {
		padding-bottom: 8px;
	}
	h1 {
		font-size: 68px;
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.02em;
	}
	h1 span {
		margin-left: 8px;
		color: var(--quiet);
		font-size: 26px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.week p,
	.day,
	.empty p {
		color: var(--quiet);
		font-size: 19px;
	}
	.empty h1 {
		padding-bottom: 8px;
		font-size: 34px;
	}
	h2 {
		padding: 22px 0 8px;
		color: var(--quiet);
		font-size: 15px;
	}
	.trip {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		column-gap: 14px;
		width: 100%;
		min-height: 76px;
		padding: 12px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.length {
		font-size: 24px;
		font-weight: 500;
	}
	em {
		margin-left: 8px;
		color: var(--charge);
		font-size: 17px;
		font-style: normal;
	}
	.when {
		grid-column: 1;
		color: var(--quiet);
	}
	.burned {
		white-space: nowrap;
	}
	.electric {
		display: grid;
		grid-area: 1 / 2 / 3 / 3;
		gap: 8px;
		width: 72px;
		color: var(--use);
		font-weight: 500;
		text-align: right;
	}
	/* Blue on battery, amber with the engine. */
	.share {
		display: block;
		height: 6px;
		border-radius: 3px;
		background: var(--fuel);
		overflow: hidden;
	}
	.share i {
		display: block;
		height: 100%;
		border-right: 2px solid var(--page);
		background: var(--use);
	}
	.back {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 12px -8px;
		padding: 0 12px 0 0;
		background: none;
		color: var(--ink);
	}
	.split {
		display: grid;
		gap: 10px;
		padding: 18px 0 26px;
		color: var(--quiet);
		font-size: 19px;
	}
	.split .share {
		height: 10px;
		border-radius: 5px;
	}
	b {
		color: var(--use);
	}

	@media (orientation: landscape) {
		.switch,
		.open .switch {
			display: block;
			width: 320px;
			margin-bottom: 14px;
		}
		.trips {
			display: grid;
			grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr);
			column-gap: 40px;
		}
		.list,
		article {
			overflow: hidden auto;
		}
		.open .list,
		.trips:not(.open) article {
			display: block;
		}
		h1 {
			font-size: 54px;
		}
		.chosen .length {
			color: var(--use);
		}
		.back {
			display: none;
		}
		.split {
			padding: 10px 0 16px;
		}
	}
</style>
