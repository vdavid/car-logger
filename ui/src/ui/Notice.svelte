<script lang="ts">
	import type { Live } from '../live.svelte';
	import Reconnect from './Reconnect.svelte';

	let { live }: { live: Live } = $props();
	const message = $derived(live.words.message);
	const detail = $derived(live.car?.link.detail);
</script>

{#if message}
	<section>
		<h2>{message.title}</h2>
		<p>{message.body}</p>
		{#if detail}<p class="detail">{detail}</p>{/if}
		{#if message.action?.call === 'reconnect'}
			<div class="again"><Reconnect link={live.car?.link} /></div>
		{:else if message.action}
			{const { call, label } = $derived(message.action)}
			<button onclick={() => window.CarNative?.[call]()}>{label}</button>
		{/if}
	</section>
{/if}

<style>
	section {
		display: grid;
		justify-items: start;
		gap: 8px;
		padding: 12px 0 20px;
	}
	h2 {
		font-size: 26px;
		font-weight: 600;
		line-height: 1.2;
	}
	p {
		max-width: 34em;
	}
	.detail {
		color: var(--quiet);
	}
	button,
	.again {
		margin-top: 8px;
	}
</style>
