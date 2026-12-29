<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { IconName } from '../logic/icons';
	import Icon from './Icon.svelte';

	interface Props {
		label: string;
		icon?: IconName;
		value: string;
		note?: string | Snippet;
		old?: boolean;
		color?: string;
		warn?: boolean;
		children?: Snippet;
	}
	let { label, icon, value, note, color, old = false, warn = false, children }: Props = $props();
</script>

<div class={['row', { marked: icon }]}>
	{#if icon}<Icon name={icon} />{/if}
	<dt>{label}</dt>
	<dd class={{ old, warn }} style:color>{value}</dd>
	{#if note}
		<dd class="note">
			{#if typeof note === 'string'}{note}{:else}{@render note()}{/if}
		</dd>
	{/if}
	{@render children?.()}
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: baseline;
		gap: 0 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	dt {
		color: var(--quiet);
	}
	dd {
		font-size: 19px;
		font-weight: 500;
		text-align: right;
	}
	.note {
		grid-column: 1 / -1;
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
</style>
