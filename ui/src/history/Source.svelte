<script lang="ts">
	import { ago } from '../logic/format';
	import type { History } from '../logic/history';

	let { history, now }: { history: History | null; now: number } = $props();
	const isOld = $derived(!!history?.fetchedAt && now - history.fetchedAt > 24 * 3_600_000);
</script>

<!-- Where the history is from, and only if that explains something missing. -->
{#if !history}
	<p>Getting the history…</p>
{:else if history.problem || isOld}
	<p>
		{history.problem ?? ''}
		{history.fetchedAt
			? `The older drives are from the copy of ${ago(now - history.fetchedAt)}.`
			: 'So this has only what’s still on this phone.'}
	</p>
{/if}

<style>
	p {
		padding-bottom: 12px;
		color: var(--soon);
		font-size: 15px;
	}
</style>
