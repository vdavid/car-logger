<script lang="ts">
	import type { Signs } from '../logic/signs';
	import RoadSign from './RoadSign.svelte';

	let { signs }: { signs: Signs } = $props();
	const words = { rain: 'Rain', wet: 'Wet' };
</script>

<!-- As they stand by the road in Sweden, so their colors have nothing to do with the app's. -->
<div class="signs">
	{#if signs.limit !== undefined}
		<div class={['limit', { over: signs.over }]}>
			<RoadSign limit={signs.limit} label="Speed limit {signs.limit}" />
		</div>
	{/if}
	{#if signs.extra || signs.noOvertaking}
		<div class="small">
			{#if signs.extra}
				{const when = $derived(words[signs.extra.when])}
				<div>
					<RoadSign limit={signs.extra.kmh} label="{when}: {signs.extra.kmh}" />
					<span aria-hidden="true">{when}</span>
				</div>
			{/if}
			{#if signs.noOvertaking}
				<div><RoadSign label="No overtaking" /></div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.signs {
		display: grid;
		justify-items: start;
		gap: 8px;
	}
	.limit {
		width: 68px;
		transform-origin: 0 100%;
	}
	/* Quietly: a little bigger. The sign itself always looks like the real one. */
	.over {
		scale: 1.18;
	}
	.small {
		display: flex;
		align-items: start;
		gap: 6px;
	}
	.small div {
		width: 40px;
	}
	span {
		display: block;
		padding-top: 3px;
		color: var(--ink);
		font-size: 13px;
		font-weight: 600;
		line-height: 1.1;
		text-align: center;
	}
	@media (prefers-reduced-motion: no-preference) {
		.limit {
			transition: scale 0.4s ease-out;
		}
	}
</style>
