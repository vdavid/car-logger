<script lang="ts">
	import type { Signs } from '../logic/signs';

	let { signs }: { signs: Signs } = $props();
</script>

{#snippet limit(kmh: number)}
	<circle cx="50" cy="50" r="50" fill="#ffcb1f" />
	<circle class="ring" cx="50" cy="50" r="43" />
	<text x="50" y="52" class={{ long: kmh >= 100 }}>{kmh}</text>
{/snippet}

<!-- As they stand by the road in Sweden, yellow with a red ring, so their colors have nothing to do with the app's. -->
<div class="signs">
	{#if signs.limit !== undefined}
		<svg
			class={['limit', { over: signs.over }]}
			viewBox="0 0 100 100"
			role="img"
			aria-label="Speed limit {signs.limit}"
		>
			{@render limit(signs.limit)}
		</svg>
	{/if}
	{#if signs.extra || signs.noOvertaking}
		<div class="small">
			{#if signs.extra}
				{const words = $derived(signs.extra.when === 'rain' ? 'Rain' : 'Wet')}
				<svg class="extra" viewBox="0 0 100 146" role="img" aria-label="{words}: {signs.extra.kmh}">
					{@render limit(signs.extra.kmh)}
					<rect x="6" y="105" width="88" height="40" rx="6" fill="#ffcb1f" />
					<text class="when" x="50" y="126">{words}</text>
				</svg>
			{/if}
			{#if signs.noOvertaking}
				<svg viewBox="0 0 100 100" role="img" aria-label="No overtaking">
					<circle cx="50" cy="50" r="50" fill="#ffcb1f" />
					<circle class="ring" cx="50" cy="50" r="43" />
					<path fill="#c8202c" d="M22 60v-9l5-2 4-9h13l4 9 3 2v9h-4v4h-6v-4h-9v4h-6v-4z" />
					<path fill="#16181a" d="M50 60v-9l5-2 4-9h13l4 9 3 2v9h-4v4h-6v-4h-9v4h-6v-4z" />
				</svg>
			{/if}
		</div>
	{/if}
</div>

<style>
	.signs {
		display: grid;
		justify-items: start;
		gap: 6px;
	}
	svg {
		display: block;
		width: 38px;
	}
	.limit {
		width: 64px;
		transform-origin: 0 100%;
	}
	.ring {
		fill: none;
		stroke: #c8202c;
		stroke-width: 13;
	}
	/* Quietly: the ring gets stronger, and the sign a little bigger. */
	.over {
		scale: 1.12;
	}
	.over .ring {
		stroke: #f01828;
		stroke-width: 17;
		r: 41px;
	}
	text {
		fill: #16181a;
		font-size: 50px;
		font-weight: 700;
		letter-spacing: -0.04em;
		text-anchor: middle;
		dominant-baseline: central;
	}
	.long {
		font-size: 34px;
	}
	.when {
		font-size: 33px;
		font-weight: 600;
		letter-spacing: 0;
	}
	.small {
		display: flex;
		gap: 6px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.limit,
		.ring {
			transition: 0.4s ease-out;
			transition-property: scale, stroke-width, r;
		}
	}
</style>
