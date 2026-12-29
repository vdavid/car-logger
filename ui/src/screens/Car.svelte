<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { MediaQuery } from 'svelte/reactivity';
	import type { Anchor } from '../car/labels';
	import type { Live } from '../live.svelte';
	import { beltLine } from '../logic/belts';
	import { carLine } from '../logic/carLine';
	import { openness } from '../logic/doors';
	import { ago } from '../logic/format';
	import { frontSeats } from '../logic/inside';
	import { openNotes, seatNotes, tireNotes, tires } from '../logic/places';
	import { liveText } from '../logic/reading';
	import { windowsOpen } from '../logic/windows';
	import Notes from '../ui/Notes.svelte';
	import Parked from '../ui/Parked.svelte';
	import Segments from '../ui/Segments.svelte';
	import SpotMap from '../ui/SpotMap.svelte';
	import Tile from '../ui/Tile.svelte';
	import Total from '../ui/Total.svelte';
	import TripResult from '../ui/TripResult.svelte';

	interface Props {
		live: Live;
		host?: Attachment<HTMLElement>;
		/** Where the wheels, doors, windows, and seats are in the picture. Empty until the picture says so. */
		places: Anchor[];
		/** The car tells something about its inside, and nobody's driving. */
		canLookInside: boolean;
		inside: boolean;
		/** Opens a trip on Trips. */
		ontrip: (id: string) => void;
	}
	let { live, host, places, canLookInside, inside = $bindable(), ontrip }: Props = $props();
	/** The car isn't there, so the screen is about where it is and how it was. On the road, a dropout doesn't count. */
	const away = $derived(live.phase !== undefined && live.phase !== 'live' && !live.driving);
	const wide = new MediaQuery('orientation: landscape');
	/** On its side the phone has room for one picture, and the map says more than the car. */
	const bigMap = $derived(
		away && wide.current && live.phase !== 'car-silent' ? live.car?.parked?.spot : undefined
	);
	const within = $derived(inside && canLookInside);

	const doors = $derived(openness(live.car, live.now));
	const windows = $derived(windowsOpen(live.car, live.now));
	const belts = $derived(beltLine(live.life.seats));
	const line = $derived(
		live.phase !== 'live'
			? undefined
			: within
				? belts
				: carLine(doors, windows, liveText(live.get('locks')))
	);

	const pressures = $derived(Object.fromEntries(tires.map(({ key }) => [key, live.get(key)])));
	const seats = $derived(Object.fromEntries(frontSeats.map(({ key }) => [key, live.get(key)])));
	const placed = (place: string) => places.some(({ text }) => text === place);
	const wheelsPlaced = $derived(tires.every(({ place }) => placed(place)));
	/** The numbers at the wheels dim when they're old. Their age is here, once. */
	const tireAge = $derived(
		Math.max(0, ...Object.values(pressures).map((r) => (r.kind === 'old' ? r.age : 0)))
	);
	/** The drive that ended here, once the car stands in its spot. */
	const drove = $derived(live.driving ? undefined : live.trips.find((trip) => trip.movingMs > 0));
	const fan = $derived(live.get('ac_fan_level'));
	const notes = (width: number, height: number) =>
		within
			? seatNotes(places, seats)
			: [...tireNotes(places, pressures), ...openNotes(places, doors, windows, width, height)];
</script>

<div class="car">
	<section class="total"><Total {live} /></section>

	{#if bigMap}
		<div class="big-map"><SpotMap spot={bigMap} /></div>
	{:else}
		<div class="stage" {@attach host}>
			{#if !away}<Notes make={notes} />{/if}
		</div>
	{/if}
	{#if line}<p class={['line', { warn: line.open }]}>{line.text}</p>{/if}

	<div class="facts">
		{#if away}
			<Parked {live} {ontrip} map={!wide.current} />
		{:else if live.car}
			{#if canLookInside}
				<Segments
					options={[
						{ value: 'outside', label: 'Outside', icon: 'car' },
						{ value: 'inside', label: 'Inside', icon: 'armchair-2' }
					]}
					chosen={inside ? 'inside' : 'outside'}
					onchoose={(side) => (inside = side === 'inside')}
				/>
			{/if}
			{#if within}
				<dl class={['tiles', 'within', { under: canLookInside }]}>
					<Tile label="Cabin" icon="armchair-2" reading={live.get('cabin_c')} unit="°C" />
					<Tile
						label="Set to"
						icon="adjustments"
						reading={live.get('set_c')}
						unit="°C"
						decimals={1}
					/>
					<Tile
						label="Fan"
						icon="car-fan"
						reading={fan}
						value={fan.kind !== 'missing' && fan.num === 0 ? 'Off' : undefined}
					/>
					<Tile label="A/C" icon="snowflake" reading={live.get('ac_w')} unit="W" />
					{#each frontSeats as { key, place, name } (key)}
						{#if !placed(place)}<Tile
								label={name}
								icon="car-seat-heater"
								reading={seats[key]}
								unit="°C"
							/>{/if}
					{/each}
				</dl>
			{:else}
				<dl class={['tiles', { under: canLookInside }]}>
					<Tile label="Outside" icon="temperature" reading={live.get('outside_c')} unit="°C" />
					{#if !canLookInside}
						<Tile label="Cabin" icon="armchair-2" reading={live.get('cabin_c')} unit="°C" />
					{/if}
					<Tile label="Battery" icon="battery-3" reading={live.get('hv_soc_pct')} unit="%" />
					<Tile label="Fuel" icon="gas-station" reading={live.get('fuel_pct')} unit="%" />
				</dl>
				{#if drove}<TripResult {live} trip={drove} onopen={ontrip} />{/if}
				{#if wheelsPlaced}
					{#if tireAge}<p class="tire-age">Tires read {ago(tireAge)}</p>{/if}
				{:else if tires.some(({ key }) => live.has(key))}
					<dl class="tires">
						{#each tires as { key, name } (key)}
							<Tile label={name} reading={pressures[key]} unit="bar" decimals={1} />
						{/each}
					</dl>
				{/if}
			{/if}
		{/if}
	</div>
</div>

<style>
	.car {
		display: grid;
		height: 100%;
		grid-template:
			'total' auto 'stage' minmax(240px, 1fr)
			'line' auto 'facts' auto / minmax(0, 1fr);
	}
	.total {
		--total: 68px;
		grid-area: total;
	}
	.stage {
		position: relative;
		grid-area: stage;
		min-height: 0;
		margin: 0 calc(-1 * var(--gap));
	}
	.big-map {
		grid-area: stage;
		padding-bottom: 16px;
	}
	.line {
		grid-area: line;
		padding-bottom: 20px;
		font-size: 21px;
		text-align: center;
	}
	.line.warn {
		font-weight: 600;
	}
	.facts {
		grid-area: facts;
	}
	.tiles,
	.tires {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 36px;
		padding: 16px 0 18px;
		border-top: 1px solid var(--line);
	}
	.tires {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}
	/* The switch above it is edge enough. */
	.under {
		border-top: 0;
	}
	.tire-age {
		padding-bottom: 14px;
		color: var(--quiet);
		font-size: 15px;
	}

	@media (orientation: landscape) {
		.car {
			column-gap: 28px;
			grid-template:
				'stage total' auto
				'stage facts' minmax(0, 1fr)
				'line facts' auto
				/ minmax(0, 1.35fr) minmax(0, 1fr);
		}
		.total {
			--total: 58px;
			padding-bottom: 20px;
		}
		.stage {
			margin: -44px 0 0 calc(-1 * var(--gap));
		}
		.tiles,
		.tires {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
			gap: 12px 20px;
			padding: 14px 0;
		}
		/* “Passenger’s seat” is long. */
		.within {
			grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		}
		.tires {
			grid-template-columns: 1fr 1fr;
		}
		.facts {
			overflow: hidden auto;
		}
		.line {
			padding-bottom: 14px;
		}
	}
</style>
