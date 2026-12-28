<script lang="ts">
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
	<svg class={{ open }} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
		<path d="M5 9l7 7 7-7" />
	</svg>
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
	svg {
		flex: none;
		fill: none;
		stroke: var(--quiet);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.open {
		rotate: 180deg;
	}
</style>
