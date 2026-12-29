<script lang="ts">
	import type { Live } from '../live.svelte';
	import { averageOf, leastKm, nowOf, nowText, targetOf } from '../logic/consumption';
	import { number } from '../logic/format';
	import { scaleColor } from '../logic/fuel';
	import Icon from './Icon.svelte';

	let { live }: { live: Live } = $props();
	const fuel = $derived(live.car?.fuel);
	const average = $derived(averageOf(fuel?.trip?.liters, fuel?.trip?.km));
	const target = $derived(targetOf(live.trips, live.trip, fuel?.trip?.km ?? 0, live.tank));
	/** A warning is the only color then. */
	const calm = $derived(!live.troubles.length && !live.belts);
	const now = $derived(nowOf(live.meter, live.now));
	const words = $derived(now && nowText(now));
	const trend = $derived(live.meter.trend);
</script>

<dl>
	<div class="trip">
		<dt>This trip{fuel?.checked === false ? ', estimated' : ''}</dt>
		{#if average === undefined}
			<dd class="wait">Average from {number(leastKm)} km on</dd>
		{:else}
			<dd
				style:color={calm && target?.kind === 'usual'
					? scaleColor(average, target.scale)
					: undefined}
			>
				{number(average, 1)}<i>
					{#if trend !== 'steady' && now && !live.resting}
						<Icon
							name={trend === 'falling' ? 'arrow-down-right' : 'arrow-up-right'}
							size={28}
							label={trend === 'falling' ? 'Getting lower' : 'Getting higher'}
						/>
					{/if}
				</i><span>l/100 km</span>
			</dd>
		{/if}
	</div>
	<div>
		{#if average !== undefined && target}
			{#if target.kind === 'cold'}
				<dt>High at first</dt>
				<dd class="word">Cold start</dd>
			{:else}
				<dt>{target.kind === 'usual' ? 'Usual so far' : 'Since refuel'}</dt>
				<dd class="small">{number(target.value, 1)}</dd>
			{/if}
		{/if}
	</div>
	<div class="now">
		{#if words && now}
			<dt>Now</dt>
			<dd class={now.kind === 'off' ? 'word' : 'small'}>
				{words.value}{#if words.unit}<span>{words.unit}</span>{/if}
			</dd>
		{/if}
	</div>
</dl>

<style>
	/* The columns keep their places and the row its height, whatever is missing. */
	dl {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 92px 86px;
		gap: 14px;
		height: 76px;
	}
	div {
		display: grid;
		grid-template-rows: 20px 52px;
		white-space: nowrap;
	}
	dt {
		color: var(--quiet);
		font-size: 15px;
	}
	dd {
		font-size: 52px;
		font-weight: 500;
		line-height: 52px;
		letter-spacing: -0.02em;
	}
	/* Whatever its size, a column's number stands on the same line as the big one. */
	dd::before {
		font-size: 52px;
		content: '\200b';
	}
	.small {
		font-size: 32px;
	}
	.word,
	.wait {
		font-size: 17px;
		letter-spacing: 0;
	}
	.wait {
		color: var(--quiet);
		font-weight: 400;
	}
	i {
		display: inline-block;
		width: 28px;
		margin: 0 4px;
		color: var(--ink);
	}
	span {
		color: var(--quiet);
		font-size: 17px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.small span {
		margin-left: 4px;
	}
</style>
