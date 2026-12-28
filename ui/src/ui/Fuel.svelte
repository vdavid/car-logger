<script lang="ts">
	import {
		categoryName,
		consumptionText,
		costsText,
		kmText,
		money,
		type CrmCar
	} from '../logic/crm';
	import { number } from '../logic/format';
	import { consumptionPoints, priceScale, scaleColor, scaleOf } from '../logic/fuel';
	import FuelChart from './FuelChart.svelte';
	import Heading from './Heading.svelte';
	import More from './More.svelte';
	import Row from './Row.svelte';

	let { car, age }: { car: CrmCar; age?: string } = $props();
	const first = 5;
	let all = $state(false);
	const shown = $derived(all ? car.fuelings : car.fuelings.slice(0, first));
	const scale = $derived(scaleOf(car.fuelings.map(({ consumption }) => consumption)));
	const prices = $derived(
		new Map(car.fuelings.map(({ currency }) => [currency, priceScale(car.fuelings, currency)]))
	);
	const points = $derived(consumptionPoints(car.fuelings));
	const years = $derived(car.years.toReversed());
	const fuelOf = (costs: CrmCar['perKm'], decimals?: number) =>
		costs
			.filter(({ fuel }) => fuel !== undefined)
			.map(({ fuel, currency }) => money(fuel!, currency, decimals))
			.join(' and ');
</script>

<div class="fuel">
	<div class="top">
		{#if age}<p class="age">{age}</p>{/if}
		{#if car.consumption !== undefined}
			<h1>{number(car.consumption, 1)}<span>l/100 km</span></h1>
			<p class="quiet">on average, from the fuel log</p>
		{/if}
		<dl>
			{#each car.perKm as cost (cost.currency)}
				<Row
					label="Cost per km"
					value={money(cost.total, cost.currency, 2)}
					note={cost.fuel === undefined
						? undefined
						: `${money(cost.fuel, cost.currency, 2)} of it for fuel`}
				/>
			{/each}
		</dl>
		{#if points.length > 2}
			<Heading text="Consumption over time" />
			<FuelChart {points} {scale} />
		{/if}
	</div>

	{#if car.fuelings.length}
		<section class="log">
			<Heading text="Fuelings" />
			<ul>
				{#each shown as fueling, i (i)}
					<li>
						<b>{number(fueling.liters, 1)} l</b>
						{#if fueling.total !== undefined}
							<b class="total">{money(fueling.total, fueling.currency)}</b>
						{/if}
						<p>{[fueling.on, kmText(fueling)].filter(Boolean).join(', ')}</p>
						{#if fueling.pricePerLiter !== undefined}
							<p
								class="total"
								style:color={scaleColor(fueling.pricePerLiter, prices.get(fueling.currency))}
							>
								{money(fueling.pricePerLiter, fueling.currency, 2)}/l
							</p>
						{/if}
						{#if fueling.consumption !== undefined}
							<p style:color={scaleColor(fueling.consumption, scale)}>
								{consumptionText(fueling.consumption)}
							</p>
						{/if}
					</li>
				{/each}
			</ul>
			{#if car.fuelings.length > first && !all}
				<More label="Show all" note={number(car.fuelings.length)} onclick={() => (all = true)} />
			{/if}
		</section>
	{/if}

	<div class="sums">
		{#if years.length}
			<Heading text="Per year" />
			<dl>
				{#each years as year (year.year)}
					{const fuel = $derived(fuelOf(year.costs))}
					{#snippet note()}
						{#if year.km !== undefined}{number(year.km)} km{/if}{#if year.consumption !== undefined}{year.km ===
							undefined
								? ''
								: ', '}<span style:color={scaleColor(year.consumption, scale)}>
								{consumptionText(year.consumption)}
							</span>{/if}{#if fuel}{year.km === undefined && year.consumption === undefined
								? ''
								: ', '}{fuel} for fuel{/if}
					{/snippet}
					<Row label={year.year} value={costsText(year.costs)} {note} />
				{/each}
			</dl>
		{/if}
		{#if car.categories.length}
			<Heading text="Per category, so far" />
			<dl>
				{#each car.categories as { category, amount, currency }, i (i)}
					<Row label={categoryName(category)} value={money(amount, currency)} />
				{/each}
			</dl>
		{/if}
	</div>
</div>

<style>
	.fuel {
		grid-area: view;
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
	.quiet {
		padding-bottom: 18px;
		color: var(--quiet);
		font-size: 19px;
	}
	.age {
		padding-bottom: 8px;
		color: var(--soon);
		font-size: 15px;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 2px 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	b {
		grid-column: 1;
		font-size: 21px;
		font-weight: 500;
	}
	p {
		grid-column: 1;
		color: var(--quiet);
		font-size: 15px;
	}
	.total {
		grid-column: 2;
		text-align: right;
	}
	.sums {
		padding-bottom: 20px;
	}

	@media (orientation: landscape) {
		.fuel {
			display: grid;
			grid-template: 'top log' auto 'sums log' 1fr / minmax(0, 1fr) minmax(0, 1fr);
			column-gap: 40px;
			overflow: hidden auto;
		}
		.log {
			grid-area: log;
			margin-top: -26px;
		}
		.sums {
			grid-area: sums;
		}
		h1 {
			font-size: 54px;
		}
	}
</style>
