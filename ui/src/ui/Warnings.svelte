<script lang="ts">
	import type { Warning } from '../guides/types';
	import Icon from './Icon.svelte';

	let { warnings }: { warnings: Warning[] } = $props();
</script>

<ul>
	{#each warnings as { level, text }, i (i)}
		<li class={level}>
			<Icon name="alert-triangle" size={24} label={level === 'danger' ? 'Danger' : 'Careful'} />
			<p>{text}</p>
		</li>
	{/each}
</ul>

<style>
	ul {
		display: grid;
		gap: 10px;
		padding: 0;
		list-style: none;
	}
	li {
		--level: var(--soon);
		display: grid;
		grid-template-columns: 24px minmax(0, 1fr);
		gap: 12px;
		padding: 12px 14px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--level) 10%, var(--page));
	}
	.danger {
		--level: var(--warn);
	}
	li :global(.icon) {
		color: var(--level);
	}
</style>
