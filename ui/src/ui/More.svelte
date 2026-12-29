<script lang="ts">
	import Icon from './Icon.svelte';

	interface Props {
		label: string;
		/** On the right. */
		note?: string;
		/** Whether what it folds is out. Leave it out for a button that's gone after its tap. */
		open?: boolean;
		onclick: () => void;
	}
	let { label, note, open, onclick }: Props = $props();
</script>

<!-- A whole row that shows the rest of something. -->
<button aria-expanded={open} {onclick}>
	{label}
	<span>{note}</span>
	<i class={{ open }}><Icon name="chevron-down" /></i>
</button>

<style>
	button {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 60px;
		padding: 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	span {
		margin-left: auto;
		color: var(--quiet);
	}
	i {
		color: var(--quiet);
	}
	.open {
		rotate: 180deg;
	}
</style>
