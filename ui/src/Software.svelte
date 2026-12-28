<script lang="ts">
	import type { CarState } from './bridge';
	import { whatsNew } from './logic/notes';
	import Sheet from './ui/Sheet.svelte';

	let { app, onclose }: { app: CarState['app']; onclose: () => void } = $props();
	const { notes, earlier } = $derived(whatsNew(app.version));
</script>

{#snippet list(notes: string[])}
	<ul>
		{#each notes as note (note)}<li>{note}</li>{/each}
	</ul>
{/snippet}

<Sheet title="Software" back {onclose}>
	<div class="columns">
		<div>
			<p class="version">{app.version}</p>
			<p class="built">Built {app.built}</p>
			<section>
				<h3>What’s new</h3>
				{#if notes.length}
					{@render list(notes)}
				{:else}
					<p>This version has no notes.</p>
				{/if}
			</section>
		</div>
		{#if earlier.length}
			<div class="earlier">
				<h3>Earlier versions</h3>
				{#each earlier as release (release.version)}
					<section>
						<h4>{release.version}</h4>
						{@render list(release.notes)}
					</section>
				{/each}
			</div>
		{/if}
	</div>
</Sheet>

<style>
	.version {
		font-size: 68px;
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.02em;
		user-select: text;
	}
	.built {
		padding: 4px 0 24px;
		color: var(--quiet);
		font-size: 19px;
		user-select: text;
	}
	section {
		padding: 16px 0 20px;
		border-top: 1px solid var(--line);
	}
	h3 {
		color: var(--quiet);
		font-size: 15px;
	}
	.earlier h3 {
		padding: 12px 0 8px;
	}
	h4 {
		margin: 0;
		font-size: 19px;
		font-weight: 500;
	}
	ul {
		display: grid;
		gap: 10px;
		padding: 8px 0 0 20px;
	}
	li::marker {
		color: var(--quiet);
	}
	.earlier li {
		color: var(--quiet);
	}

	@media (orientation: landscape) {
		.columns {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
		.version {
			font-size: 54px;
		}
		.earlier h3 {
			padding-top: 0;
		}
	}
</style>
