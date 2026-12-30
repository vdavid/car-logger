<script lang="ts" generics="T extends string">
	import type { IconName } from '../logic/icons';
	import Icon from './Icon.svelte';

	interface Props {
		options: readonly { value: T; label: string; icon?: IconName }[];
		chosen: T;
		onchoose: (value: T) => void;
	}
	let { options, chosen, onchoose }: Props = $props();
</script>

<!-- Two views of one screen. Off the road only, since it asks for a tap. -->
<div class="segments">
	{#each options as { value, label, icon } (value)}
		<button aria-pressed={chosen === value} onclick={() => onchoose(value)}>
			{#if icon}<Icon name={icon} />{/if}{label}
		</button>
	{/each}
</div>

<style>
	.segments {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 4px;
		padding: 4px;
		border-radius: 12px;
		background: var(--raised);
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 48px;
		border-radius: 9px;
		background: none;
		color: var(--quiet);
	}
	button[aria-pressed='true'] {
		background: var(--line);
		color: var(--ink);
	}
</style>
