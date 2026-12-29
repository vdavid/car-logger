<script lang="ts">
	import Icon from './Icon.svelte';

	interface Props {
		text: string;
		note?: string;
		on: boolean;
		/** Only for this one's box, when the row itself does something else. */
		onopen?: () => void;
		/** Where the guide is right now. */
		here?: boolean;
		ontick: () => void;
	}
	let { text, note, on, onopen, here = false, ontick }: Props = $props();
</script>

{#snippet words()}
	<span class="words">
		{text}
		{#if note}<small>{note}</small>{/if}
	</span>
{/snippet}

<!-- A row to tick off, tall enough for a glove. -->
{#if onopen}
	<div class={['row', { on, here }]}>
		<button class="box" role="checkbox" aria-checked={on} aria-label={text} onclick={ontick}>
			<Icon name={on ? 'square-check' : 'square'} size={28} />
		</button>
		<button class="open" aria-current={here ? 'step' : undefined} onclick={onopen}>
			{@render words()}
		</button>
	</div>
{:else}
	<button class={['row', { on }]} role="checkbox" aria-checked={on} onclick={ontick}>
		<Icon name={on ? 'square-check' : 'square'} size={28} />
		{@render words()}
	</button>
{/if}

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		width: 100%;
		min-height: 64px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	div.row {
		gap: 0;
		padding: 0;
	}
	.row :global(.icon) {
		color: var(--quiet);
	}
	.on :global(.icon) {
		color: var(--charge);
	}
	.words {
		flex: 1;
		min-width: 0;
		font-size: 18px;
	}
	.on .words {
		color: var(--quiet);
	}
	.here .words {
		font-weight: 600;
	}
	small {
		display: block;
		color: var(--quiet);
		font-size: 15px;
	}
	.box,
	.open {
		display: flex;
		align-items: center;
		min-height: 64px;
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.box {
		flex: none;
		padding: 0 14px 0 0;
	}
	.open {
		flex: 1;
		min-width: 0;
		padding: 10px 0;
	}
</style>
