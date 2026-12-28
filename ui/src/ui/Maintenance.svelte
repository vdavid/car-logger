<script lang="ts">
	import { itemName, itemNote, itemText, sortItems, type CrmCar, type Item } from '../logic/crm';
	import { number } from '../logic/format';
	import Heading from './Heading.svelte';
	import More from './More.svelte';

	interface Props {
		car: CrmCar;
		now: number;
		driving: boolean;
		age?: string;
	}
	let { car, now, driving, age }: Props = $props();
	const items = $derived(sortItems(car.maintenance));
	let open = $state(false);
</script>

{#snippet row(item: Item)}
	{const note = $derived(itemNote(item))}
	<li>
		<b>{itemName(item)}</b>
		<!-- The CRM decides what's worth a color. -->
		<span class={item.tone}>{itemText(item, car, now)}</span>
		{#if note.length}
			<p>
				{#each note as part, i (i)}<i>{part}</i>{' '}{/each}
			</p>
		{/if}
	</li>
{/snippet}

<section>
	<Heading text="Maintenance" {age} />
	{#if items.due.length}
		<ul>
			{#each items.due as item, i (i)}{@render row(item)}{/each}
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
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 2px 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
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
