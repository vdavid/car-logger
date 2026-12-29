<script lang="ts">
	import {
		categoryName,
		commentText,
		costText,
		isLong,
		kmText,
		type ServiceEntry
	} from '../logic/crm';
	import { number } from '../logic/format';
	import { kindIcon } from '../logic/icons';
	import Icon from './Icon.svelte';
	import Heading from './Heading.svelte';
	import More from './More.svelte';

	interface Props {
		entries: ServiceEntry[];
		driving: boolean;
		age?: string;
	}
	let { entries, driving, age }: Props = $props();
	const first = 5;
	let all = $state(false);
	/** The long comments that are shown whole. */
	let whole = $state<number[]>([]);
	const shown = $derived(all && !driving ? entries : entries.slice(0, first));
</script>

<section>
	<Heading text="Service log" {age} />
	<ul>
		{#each shown as entry, i (i)}
			{const comment = $derived(entry.comment && commentText(entry.comment))}
			{const cut = $derived(!!comment && isLong(comment) && !whole.includes(i))}
			<li class="marked">
				<Icon name={kindIcon(entry.category)} />
				<b>{categoryName(entry.category)}</b>
				{#if entry.cost !== undefined}<span>{costText(entry.cost, entry.currency)}</span>{/if}
				<p>{[entry.on, kmText(entry)].filter(Boolean).join(', ')}</p>
				{#if comment}
					<p class={['comment', { cut }]}>{comment}</p>
					{#if cut && !driving}<button onclick={() => whole.push(i)}>Read on</button>{/if}
				{/if}
			</li>
		{/each}
	</ul>
	{#if entries.length > first && !all && !driving}
		<More label="Show all" note={number(entries.length)} onclick={() => (all = true)} />
	{/if}
</section>

<style>
	section {
		padding-bottom: 20px;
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
	p {
		grid-column: 1 / -1;
		color: var(--quiet);
		font-size: 15px;
	}
	.comment {
		padding-top: 6px;
		color: var(--ink);
		font-size: 16px;
		white-space: pre-line;
		overflow-wrap: anywhere;
		user-select: text;
	}
	.cut {
		display: -webkit-box;
		overflow: hidden;
		line-clamp: 3;
		-webkit-line-clamp: 3;
		-webkit-box-orient: vertical;
	}
	button {
		justify-self: start;
		min-height: 48px;
		margin-bottom: -12px;
		padding: 0 16px 0 0;
		background: none;
		color: var(--use);
		font-weight: 500;
	}
</style>
