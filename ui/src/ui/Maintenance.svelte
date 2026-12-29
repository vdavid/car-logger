<script lang="ts">
	import type { Attention } from '../bridge';
	import {
		itemName,
		itemNote,
		itemText,
		snoozeText,
		sortItems,
		splitSnoozed,
		type CrmCar,
		type Item
	} from '../logic/crm';
	import { number } from '../logic/format';
	import { maintenanceIcon } from '../logic/icons';
	import Icon from './Icon.svelte';
	import Heading from './Heading.svelte';
	import More from './More.svelte';

	interface Props {
		car: CrmCar;
		attention: Attention;
		now: number;
		driving: boolean;
		age?: string;
		/** Opens the item's page. */
		ontask: (id: string) => void;
	}
	let { car, attention, now, driving, age, ontask }: Props = $props();
	const items = $derived(sortItems(car.maintenance));
	const due = $derived(splitSnoozed(items.due, attention.snoozed));
	const native = window.CarNative;
	let open = $state(false);
</script>

{#snippet words(item: Item)}
	{const note = $derived(itemNote(item))}
	{#if note.length}
		<p>
			{#each note as part, i (i)}<i>{part}</i>{' '}{/each}
		</p>
	{/if}
{/snippet}

{#snippet row(item: Item, isDue = false, isAsleep = false)}
	<li>
		{#snippet inside()}
			<Icon name={maintenanceIcon(item.name)} />
			<b class={{ dot: attention.dots.includes(item.id), calm: isAsleep }}>{itemName(item)}</b>
			<!-- The CRM decides what's worth a color. -->
			<span class={isAsleep ? 'calm' : item.tone}>{itemText(item, car, now)}</span>
			{#if isAsleep}<p>{snoozeText(attention.snoozed[item.id], now)}</p>
			{:else}{@render words(item)}{/if}
		{/snippet}
		{#if driving}
			<div class="open marked">{@render inside()}</div>
		{:else}
			<button class="open marked" onclick={() => ontask(item.id)}>{@render inside()}</button>
			{#if isAsleep}
				<button class="nap" onclick={() => native?.unsnooze(item.id)}>Undo</button>
			{:else if isDue}
				<button class="nap" onclick={() => native?.snooze(item.id)}>Snooze</button>
			{/if}
		{/if}
	</li>
{/snippet}

<section>
	<Heading text="Maintenance" {age} />
	{#if items.due.length}
		<ul>
			{#each due.awake as item (item)}{@render row(item, true)}{/each}
			{#each due.asleep as item (item)}{@render row(item, true, true)}{/each}
		</ul>
	{:else}
		<p class="fine">Nothing due</p>
	{/if}
	{#if items.rest.length && !driving}
		<More
			label={items.due.length ? 'Everything else' : 'What’s next'}
			note={number(items.rest.length)}
			{open}
			onclick={() => (open = !open)}
		/>
		{#if open}
			<ul>
				{#each items.rest as item, i (i)}{@render row(item)}{/each}
			</ul>
		{/if}
	{/if}
</section>

<style>
	section {
		padding-bottom: 26px;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		position: relative;
		border-top: 1px solid var(--line);
	}
	.open {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		width: 100%;
		align-items: baseline;
		align-content: center;
		gap: 2px 16px;
		min-height: 60px;
		padding: 14px 0;
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	b {
		font-size: 19px;
		font-weight: 500;
	}
	span {
		font-weight: 500;
		text-align: right;
	}
	.bad {
		color: var(--warn);
	}
	.warn {
		color: var(--soon) !important;
	}
	.calm {
		color: var(--quiet);
		font-weight: 400;
	}
	/* The same as on Service in the navigation. */
	.dot::before {
		display: inline-block;
		width: 10px;
		height: 10px;
		margin-right: 10px;
		border-radius: 50%;
		background: var(--warn);
		content: '';
	}
	.nap {
		position: absolute;
		right: 0;
		bottom: 10px;
		min-height: 48px;
		padding: 0 14px;
		background: var(--line);
		color: var(--ink);
	}
	/* Room for the button beside it. */
	li:has(.nap) p {
		min-height: 44px;
		margin-right: 104px;
	}
	li p {
		grid-column: 1 / -1;
		color: var(--quiet);
		font-size: 15px;
	}
	/* A line never breaks inside a number. */
	i {
		display: inline-block;
		font-style: normal;
	}
	.fine {
		padding: 0 0 16px;
		font-size: 24px;
		font-weight: 500;
	}
</style>
