<script lang="ts">
	import type { CarState } from '../bridge';

	/** `quiet` is for next to something that matters more. */
	let { link, quiet = false }: { link?: CarState['link']; quiet?: boolean } = $props();
	const busy = $derived(!!link?.reconnecting);
</script>

<!-- What it's doing stands in the link's `detail`, which the page shows next to this. -->
<button class={{ quiet }} disabled={busy} onclick={() => window.CarNative?.reconnect()}>
	{busy ? 'Reconnecting' : 'Reconnect'}
</button>

<style>
	button {
		flex: none;
	}
	.quiet {
		padding: 0 14px;
		background: var(--line);
		color: var(--ink);
	}
	button:disabled {
		background: var(--line);
		color: var(--quiet);
	}
</style>
