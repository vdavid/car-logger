<script lang="ts">
	import { breakdownOf, type CostPart } from './logic/costs';
	import { commentText, copyAge, money, type CrmCar } from './logic/crm';
	import type { Crm } from './bridge';
	import { number, plural } from './logic/format';
	import Heading from './ui/Heading.svelte';
	import More from './ui/More.svelte';
	import Row from './ui/Row.svelte';
	import Sheet from './ui/Sheet.svelte';

	interface Props {
		car: CrmCar;
		crm: Crm | null;
		now: number;
		currency: string;
		onclose: () => void;
	}
	let { car, crm, now, currency, onclose }: Props = $props();
	const costs = $derived(breakdownOf(car, currency));
	const age = $derived(copyAge(crm, now));

	const first = 5;
	let opened = $state<string | null>(null);
	let all = $state(false);
	function toggle(name: string) {
		opened = opened === name ? null : name;
		all = false;
	}

	const sum = (amount: number) => money(Math.round(amount), currency);
	const perKm = (amount: number) =>
		amount > 0 && amount < 0.005 ? `Under ${money(0.01, currency, 2)}` : money(amount, currency, 2);
	const percent = (share: number) =>
		share > 0 && share < 0.005 ? 'under 1%' : `${number(share * 100)}%`;
	/** From light to dark, by size. The rows have the same order and the same marks. */
	const shade = (i: number, count: number) =>
		`color-mix(in oklab, #59656f ${count > 1 ? Math.round((i / (count - 1)) * 100) : 0}%, #e6edf2)`;
</script>

{#snippet inside(part: CostPart)}
	<div class="inside">
		{#if part.kinds.length && !part.entries.length}
			<ul>
				{#each part.kinds as { name, amount } (name)}
					<li><b>{name}</b><span>{sum(amount)}</span></li>
				{/each}
			</ul>
		{/if}
		{#if part.entries.length}
			<ul>
				{#each all ? part.entries : part.entries.slice(0, first) as { on, name, comment, amount }, i (i)}
					<li>
						<b>{name}</b><span>{money(amount, currency)}</span>
						<p>{on}</p>
						{#if comment}<p class="comment">{commentText(comment)}</p>{/if}
					</li>
				{/each}
			</ul>
			{#if part.entries.length > first && !all}
				<More label="Show all" note={number(part.entries.length)} onclick={() => (all = true)} />
			{/if}
			{#if part.beyond > 0}
				<p>Another {sum(part.beyond)} of it is only a sum on this phone.</p>
			{/if}
		{:else}
			<p>This phone only gets the sum. The single payments are in the CRM.</p>
		{/if}
	</div>
{/snippet}

<Sheet title="Cost per km" back {onclose}>
	{#if costs}
		<div class="columns">
			<div class="top">
				{#if age}<p class="age">{age}</p>{/if}
				<p class="total">{money(costs.total, currency, 2)}<span>per km</span></p>
				<p class="span">
					{sum(costs.amount)} for {number(Math.round(costs.km))} km{#if costs.since}, since {costs.since}{/if}
				</p>
				<div class="bar" aria-hidden="true">
					{#each costs.parts as part, i (part.name)}
						<i style:flex-grow={part.amount} style:background={shade(i, costs.parts.length)}></i>
					{/each}
				</div>
			</div>

			<section class="parts">
				{#each costs.parts as part, i (part.name)}
					<button
						class="part"
						aria-expanded={opened === part.name}
						onclick={() => toggle(part.name)}
					>
						<i style:background={shade(i, costs.parts.length)}></i>
						<span class="name">{part.name}</span>
						<span class="value">{perKm(part.perKm)}</span>
						<svg
							class={{ open: opened === part.name }}
							viewBox="0 0 24 24"
							width="22"
							height="22"
							aria-hidden="true"
						>
							<path d="M5 9l7 7 7-7" />
						</svg>
						<span class="note">{sum(part.amount)}, {percent(part.share)}</span>
					</button>
					{#if opened === part.name}{@render inside(part)}{/if}
				{/each}
			</section>

			<div class="rest">
				{#if costs.years.length}
					<Heading text="Per year" />
					<dl>
						{#each costs.years as { year, km, amount, perKm: value, fuelPerKm } (year)}
							<Row
								label={year}
								value={value === undefined ? sum(amount) : `${perKm(value)} per km`}
								note={[
									value !== undefined && sum(amount),
									km === undefined ? 'km unknown' : `${number(km)} km`,
									fuelPerKm !== undefined && `${perKm(fuelPerKm)} per km for fuel`
								]
									.filter(Boolean)
									.join(', ')}
							/>
						{/each}
					</dl>
					<p class="words">
						A year has what was paid in it. New tires make one year dearer, and the next ones
						cheaper.
					</p>
				{/if}
				<Heading text="What’s not in it" />
				<p class="words">
					The price of the car, and the value it loses. Also whatever is in the CRM without a price.
					{#if costs.unpriced}
						That goes for {plural(costs.unpriced, 'fueling', 'fuelings')} too.
					{/if}
				</p>
				{#if costs.unexplained > 0}
					<p class="words">
						The parts don’t explain {sum(costs.unexplained)} of the total.
					</p>
				{:else if costs.unexplained < 0}
					<p class="words">
						The parts are {sum(-costs.unexplained)} more than the total. The CRM’s numbers don’t fit together.
					</p>
				{/if}
			</div>
		</div>
	{/if}
</Sheet>

<style>
	.age {
		padding-bottom: 8px;
		color: var(--soon);
		font-size: 15px;
	}
	.total {
		font-size: 68px;
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.02em;
	}
	.total span {
		margin-left: 10px;
		color: var(--quiet);
		font-size: 26px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.span {
		padding-top: 4px;
		color: var(--quiet);
		font-size: 19px;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 28px;
		margin: 24px 0 18px;
		border-radius: 6px;
		overflow: hidden;
	}
	.bar i {
		flex-basis: 0;
		min-width: 2px;
	}
	.part {
		display: grid;
		grid-template-columns: 14px minmax(0, 1fr) auto 22px;
		align-items: center;
		align-content: center;
		gap: 0 12px;
		width: 100%;
		min-height: 68px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.part i {
		width: 14px;
		height: 14px;
		border-radius: 4px;
	}
	.name {
		font-size: 19px;
		font-weight: 500;
	}
	.value {
		font-size: 21px;
		font-weight: 500;
	}
	.note {
		grid-column: 2 / 4;
		color: var(--quiet);
		font-size: 15px;
	}
	svg {
		fill: none;
		stroke: var(--quiet);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.open {
		rotate: 180deg;
	}
	.inside {
		margin-bottom: 14px;
		padding: 2px 16px;
		border-radius: 12px;
		background: var(--raised);
	}
	.inside p {
		padding: 12px 0;
		color: var(--quiet);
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
		padding: 12px 0;
	}
	li + li,
	ul + p {
		border-top: 1px solid var(--line);
	}
	b,
	li span {
		font-weight: 500;
	}
	.inside li p {
		grid-column: 1 / -1;
		padding: 0;
	}
	.inside li .comment {
		padding-top: 4px;
		color: var(--ink);
		white-space: pre-line;
		overflow-wrap: anywhere;
		user-select: text;
	}
	.words {
		padding: 0 0 12px;
		color: var(--quiet);
		font-size: 15px;
	}

	@media (orientation: landscape) {
		.columns {
			display: grid;
			grid-template: 'top parts' auto 'rest parts' 1fr / minmax(0, 1fr) minmax(0, 1fr);
			column-gap: 40px;
		}
		.top {
			grid-area: top;
		}
		.parts {
			grid-area: parts;
		}
		.rest {
			grid-area: rest;
		}
		.total {
			font-size: 54px;
		}
	}
</style>
