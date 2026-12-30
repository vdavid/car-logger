<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Live } from '../live.svelte';
	import { kilowatts } from '../logic/energy';
	import { ageOf, numberOr } from '../logic/format';
	import AtRest from '../ui/AtRest.svelte';
	import Consumption from '../ui/Consumption.svelte';
	import { freshness } from '../logic/trace';
	import Icon from '../ui/Icon.svelte';
	import Gears from '../ui/Gears.svelte';
	import Notice from '../ui/Notice.svelte';
	import PowerFlow from '../ui/PowerFlow.svelte';
	import RoadSigns from '../ui/RoadSigns.svelte';
	import Telltales from '../ui/Telltales.svelte';
	import Total from '../ui/Total.svelte';

	let { live, host }: { live: Live; host?: Attachment<HTMLElement> } = $props();
	const speed = $derived(live.get('speed_kmh'));
	/** Parked without a car, a big dash says nothing. */
	const speedShown = $derived(live.driving || speed.kind !== 'missing');
	const power = $derived(live.power);
	const counting = $derived(live.driving && live.phase === 'live' && !!live.car?.fuel?.trip);
	/** Warnings come first, so nothing new shows up next to them. */
	const looking = $derived(
		counting && live.resting && !live.troubles.length && !live.belts && (!!live.tank || !!live.trip)
	);
	const flowing = $derived(power.kw !== undefined && power.battery !== 'rest');
	const fresh = $derived(freshness(live.now - (live.measuredAt ?? 0)));
</script>

<div class="drive">
	{#if live.telltales.known}
		<div class="telltales"><Telltales lit={live.telltales} /></div>
	{/if}

	{#if speedShown}
		<section class="speed">
			<p class={['big', { long: numberOr(speed).length > 2, old: speed.kind === 'old' }]}>
				{numberOr(speed)}
			</p>
			<div class="beside">
				<RoadSigns signs={live.signs} />
				<p class="unit">
					km/h{#if speed.kind === 'old'}<br /><small>{ageOf(speed)}</small>{/if}
				</p>
			</div>
			<Gears gear={live.get('gear')} />
		</section>
	{/if}

	{#if live.troubles.length || live.belts}
		<div class="troubles">
			{#if live.belts}
				<p class="belt">
					<Icon name="seatbelt" size={40} />
					{live.belts}
				</p>
			{/if}
			{#if live.troubles.length}
				<ul>
					{#each live.troubles.slice(0, 2) as trouble (trouble)}<li>{trouble}</li>{/each}
				</ul>
			{/if}
		</div>
	{/if}

	<div class="beside-it">
		<div class="stage" {@attach host}></div>
		<section class={['total', { counting }]}>
			{#if counting}<Consumption {live} />{/if}
			{#if looking}<AtRest {live} />{:else}<Total {live} small={counting} />{/if}
		</section>
	</div>

	{#if (live.phase === 'live' || live.energy.state !== 'unknown') && live.has('hv_current_a')}
		<section class="flow power">
			<p class="words">
				<b class="tone-{power.tone}">{power.title}</b>
				{#if flowing}
					<span class="tone-{power.battery}" style:opacity={0.4 + 0.6 * fresh}>
						{kilowatts(power.kw!)}
					</span>
				{/if}
			</p>
			<PowerFlow {live} />
		</section>
	{:else if !live.driving}
		<div class="flow"><Notice {live} /></div>
	{/if}
</div>

<style>
	.drive {
		display: grid;
		height: 100%;
		grid-template:
			'telltales' auto 'speed' auto 'troubles' auto 'stage' minmax(180px, 1fr)
			'flow' auto 'total' auto / minmax(0, 1fr);
	}
	.telltales {
		grid-area: telltales;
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
		letter-spacing: -0.02em;
	}
	/* Three digits leave room for the gear. */
	.big.long {
		font-size: 158px;
	}
	.beside {
		display: grid;
		gap: 8px;
	}
	.unit {
		color: var(--quiet);
		font-size: 20px;
		white-space: nowrap;
	}
	small {
		font-size: 15px;
	}
	.troubles {
		grid-area: troubles;
		display: grid;
		gap: 12px;
		padding-top: 24px;
	}
	ul {
		display: grid;
		gap: 8px;
		padding: 0;
		list-style: none;
	}
	.belt {
		display: flex;
		align-items: center;
		gap: 12px;
		color: var(--warn);
		font-size: 24px;
		font-weight: 600;
		line-height: 1.15;
	}
	li {
		padding: 10px 16px;
		border-radius: 10px;
		background: var(--warn);
		color: var(--page);
		font-size: 21px;
		font-weight: 600;
	}
	/* One column on its side, and nothing by itself upright. */
	.beside-it {
		display: contents;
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
	.total.counting {
		padding: 14px 0 2px;
	}

	@media (orientation: landscape) {
		.drive {
			column-gap: 28px;
			grid-template:
				'telltales right' auto
				'speed right' auto
				'troubles right' auto
				'flow right' minmax(auto, 1fr)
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
		.beside-it {
			display: grid;
			grid-area: right;
			grid-template: 'stage' minmax(0, 1fr) 'total' auto / minmax(0, 1fr);
			min-height: 0;
		}
		.stage {
			margin: -44px 0 0;
		}
		.troubles {
			gap: 8px;
			padding-top: 10px;
		}
		li {
			padding: 6px 14px;
			font-size: 19px;
		}
		.belt :global(svg) {
			width: 34px;
			height: 34px;
		}
		ul {
			gap: 6px;
		}
		.flow {
			align-self: end;
			padding-bottom: 6px;
		}
		/* What the speed and the warnings leave. The trace gives way first, then the words shrink, then the bar goes, and then the words. */
		.power {
			display: flex;
			flex-direction: column;
			justify-content: flex-end;
			align-self: stretch;
			container-type: size;
			overflow: hidden;
		}
		@container (max-height: 72px) {
			.words {
				padding-bottom: 2px;
				font-size: 20px;
				line-height: 1.15;
			}
			/* A little air under the last warning. */
			.power > :global(canvas) {
				flex-basis: 22px;
			}
		}
		@container (max-height: 40px) {
			.power > :global(canvas) {
				display: none;
			}
		}
		@container (max-height: 24px) {
			.words {
				display: none;
			}
		}
		.total {
			--total: 52px;
			padding: 0 0 14px;
		}
		.total.counting {
			padding: 0;
		}
	}
</style>
