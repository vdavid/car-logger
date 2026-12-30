<script lang="ts">
	import { categoryName, commentText, type ServiceEntry } from '../logic/crm';

	let { entries }: { entries: ServiceEntry[] } = $props();
	let opened = $state<number | null>(null);
</script>

<!-- Entries of the service log, which unfold to their comment. -->
{#each entries as entry, i (i)}
	<button aria-expanded={opened === i} onclick={() => (opened = opened === i ? null : i)}>
		In the service log: {categoryName(entry.category)}, {entry.on}
	</button>
	{#if opened === i && entry.comment}<p>{commentText(entry.comment)}</p>{/if}
{/each}

<style>
	button {
		display: block;
		min-height: 48px;
		padding: 0;
		background: none;
		color: var(--use);
		font-weight: 500;
		text-align: left;
	}
	p {
		margin-bottom: 10px;
		padding: 12px 16px;
		border-radius: 12px;
		background: var(--raised);
		font-size: 16px;
		white-space: pre-line;
		overflow-wrap: anywhere;
		user-select: text;
	}
</style>
