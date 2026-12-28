<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Live } from '../live.svelte';
	import { kilowatts } from '../logic/energy';
	import { ageOf, dash, numberOr } from '../logic/format';
	import Notice from '../ui/Notice.svelte';
	import PowerBar from '../ui/PowerBar.svelte';
	import Total from '../ui/Total.svelte';

	let { live, host }: { live: Live; host?: Attachment<HTMLElement> } = $props();
	const speed = $derived(live.get('speed_kmh'));
	const gear = $derived(live.get('gear'));
	/** Parked without a car, a big dash says nothing. */
	const speedShown = $derived(live.driving || speed.kind !== 'missing');
	const power = $derived(live.power);
	const flowing = $derived(power.kw !== undefined && power.battery !== 'rest');
</script>

<div class="drive">
	{#if speedShown}
		<section class="speed">
			<p class={['big', { long: numberOr(speed).length > 2, old: speed.kind === 'old' }]}>
				{numberOr(speed)}
			</p>
			<p class="unit">
				km/h{#if speed.kind === 'old'}<br /><small>{ageOf(speed)}</small>{/if}
			</p>
			{#if gear.kind !== 'missing'}
				<p class={['gear', { old: gear.kind === 'old' }]}>{gear.text ?? dash}</p>
			{/if}
		</section>
	{/if}

	{#if live.troubles.length}
		<ul class="troubles">
			{#each live.troubles.slice(0, 2) as trouble (trouble)}<li>{trouble}</li>{/each}
		</ul>
	{/if}

	<div class="stage" {@attach host}></div>

	{#if live.phase === 'live' && live.has('hv_current_a')}
		<section class="flow">
			<p class="words">
				<b class="tone-{power.tone}">{power.title}</b>
				{#if flowing}<span>{kilowatts(power.kw!)}</span>{/if}
			</p>
			<PowerBar {power} />
		</section>
	{:else if !live.driving}
		<div class="flow"><Notice {live} /></div>
	{/if}

	<section class="total"><Total {live} /></section>
</div>

<style>
	.drive {
		display: grid;
		height: 100%;
		grid-template:
			'speed' auto 'troubles' auto 'stage' minmax(180px, 1fr)
			'flow' auto 'total' auto / minmax(0, 1fr);
	}
	.speed {
		grid-area: speed;
		display: flex;
		align-items: flex-end;
		gap: 12px;
		padding-top: 12px;
	}
	.big {
		margin-left: -0.04em;
		font-size: 196px;
		font-weight: 500;
		line-height: 0.8;
		letter-spacing: -0.05em;
	}
	/* Three digits leave room for the gear. */
	.big.long {
		font-size: 158px;
	}
	.unit {
		color: var(--quiet);
		font-size: 20px;
		white-space: nowrap;
	}
	small {
		font-size: 15px;
	}
	.gear {
		margin-left: auto;
		font-size: 76px;
		font-weight: 500;
		line-height: 0.85;
	}
	.troubles {
		grid-area: troubles;
		display: grid;
		gap: 8px;
		padding: 24px 0 0;
		list-style: none;
	}
	li {
		padding: 10px 16px;
		border-radius: 10px;
		background: var(--warn);
		color: var(--page);
		font-size: 21px;
		font-weight: 600;
	}
	.stage {
		grid-area: stage;
		min-height: 0;
		margin: 0 calc(-1 * var(--gap));
	}
	.flow {
		grid-area: flow;
	}
	.words {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		padding-bottom: 10px;
		font-size: 26px;
		white-space: nowrap;
	}
	.words b {
		font-weight: 600;
	}
	.words span {
		font-weight: 500;
	}
	.total {
		grid-area: total;
		padding: 22px 0 14px;
	}

	@media (orientation: landscape) {
		.drive {
			column-gap: 28px;
			grid-template:
				'speed stage' auto
				'troubles stage' minmax(0, 1fr)
				'flow total' auto
				/ minmax(0, 1.15fr) minmax(0, 1fr);
		}
		.speed {
			padding-top: 0;
		}
		.big {
			font-size: 216px;
		}
		.big.long {
			font-size: 184px;
		}
		.stage {
			margin: -44px 0 0;
		}
		.troubles {
			align-content: start;
			padding-top: 18px;
		}
		li {
			padding: 6px 14px;
			font-size: 19px;
		}
		.flow {
			align-self: end;
			padding-bottom: 20px;
		}
		.total {
			--total: 52px;
			padding: 0 0 14px;
		}
	}
</style>
