<script lang="ts">
	import { blocksOf, type Piece } from '../logic/noteText';

	let { text }: { text: string } = $props();
	const blocks = $derived(blocksOf(text));
</script>

{#snippet words(pieces: Piece[])}
	{#each pieces as { text, bold, italic, code, href }, i (i)}
		{#if href}<button class={{ bold, italic }} onclick={() => window.CarNative?.openLink(href)}>
				{text}
			</button>{:else}<span class={{ bold, italic, code }}>{text}</span>{/if}
	{/each}
{/snippet}

<!-- The owner's Markdown from the CRM, as text only. Never `{@html}`. -->
<div>
	{#each blocks as { kind, depth, marker, pieces }, i (i)}
		{#if kind === 'item'}
			<p class="item" style:padding-left="{depth * 20}px">
				<span class="marker">{marker}</span><span>{@render words(pieces)}</span>
			</p>
		{:else}
			<p class={kind}>{@render words(pieces)}</p>
		{/if}
	{/each}
</div>

<style>
	div {
		display: grid;
		gap: 12px;
		font-size: 18px;
		line-height: 1.45;
		overflow-wrap: anywhere;
		user-select: text;
	}
	p {
		white-space: pre-line;
	}
	.heading {
		padding-top: 6px;
		font-size: 19px;
		font-weight: 600;
	}
	.item {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 10px;
	}
	.item + .item {
		margin-top: -4px;
	}
	.marker {
		min-width: 12px;
		color: var(--quiet);
	}
	.code {
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--raised);
		font-family: ui-monospace, monospace;
		font-size: 0.88em;
	}
	p.code {
		padding: 12px 14px;
		white-space: pre-wrap;
	}
	.bold {
		font-weight: 600;
	}
	.italic {
		font-style: italic;
	}
	button {
		display: inline;
		min-height: 0;
		/* Easier to hit, without moving the lines apart. */
		margin: -10px 0;
		padding: 10px 0;
		border-radius: 4px;
		background: none;
		color: var(--use);
		font-weight: 500;
		text-align: left;
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--use) 45%, transparent);
		text-underline-offset: 3px;
		overflow-wrap: anywhere;
	}
</style>
