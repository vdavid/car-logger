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
		/** Makes it a button, which opens what's behind it. */
		onopen?: () => void;
	}
	let {
		label,
		icon,
		value,
		note,
		color,
		old = false,
		warn = false,
		children,
		onopen
	}: Props = $props();
</script>

<div class={['row', { marked: icon, opens: onopen }]}>
	{#if icon}<Icon name={icon} />{/if}
	<dt>{label}</dt>
	<dd class={{ old, warn }} style:color>{value}</dd>
	{#if note}
		<dd class="note">
			{#if typeof note === 'string'}{note}{:else}{@render note()}{/if}
		</dd>
	{/if}
	{@render children?.()}
	{#if onopen}
		<button onclick={onopen} aria-label={label}></button>
		<span><Icon name="chevron-right" /></span>
	{/if}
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
	.opens {
		position: relative;
		padding-right: 32px;
	}
	/* The whole row, without taking the list's meaning away. */
	button {
		position: absolute;
		inset: 0 -8px;
		min-height: 0;
		border-radius: 6px;
		background: none;
	}
	button:active {
		background: rgb(255 255 255 / 5%);
	}
	span {
		position: absolute;
		top: 16px;
		right: 0;
		color: var(--quiet);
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
