<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Live } from '../live.svelte';
	import { doorsLine, openings, openness } from '../logic/doors';
	import { liveText } from '../logic/reading';
	import Notice from '../ui/Notice.svelte';
	import Tile from '../ui/Tile.svelte';
	import Total from '../ui/Total.svelte';

	let { live, host }: { live: Live; host?: Attachment<HTMLElement> } = $props();
	const doorsKnown = $derived(live.phase === 'live' && openings.some(({ key }) => live.has(key)));
	const doors = $derived(doorsLine(openness(live.car, live.now)));

	const tires = [
		{ key: 'tire_fl_bar', label: 'Front left' },
		{ key: 'tire_fr_bar', label: 'Front right' },
		{ key: 'tire_rl_bar', label: 'Rear left' },
		{ key: 'tire_rr_bar', label: 'Rear right' }
	];
	const lights: Record<string, string> = {
		off: 'Off',
		position: 'Dimmed',
		low: 'On',
		high: 'High beam'
	};
	const lamp = $derived(live.get('lights'));
	const belts = $derived(
		[
			{ name: 'Driver', worn: liveText(live.get('belt_driver')) },
			{ name: 'Passenger', worn: liveText(live.get('belt_passenger')) }
		].filter(({ worn }) => worn)
	);
</script>

<div class="car">
	<section class="total"><Total {live} /></section>

	<div class="stage" {@attach host}></div>
	{#if doorsKnown}<p class={['doors', { warn: doors.open }]}>{doors.text}</p>{/if}

	<div class="facts">
		{#if live.words.message}
			<Notice {live} />
		{:else if live.car}
			<dl class="tiles">
				<Tile label="Outside" reading={live.get('outside_c')} unit="°C" />
				<Tile label="Cabin" reading={live.get('cabin_c')} unit="°C" />
				<Tile label="Battery" reading={live.get('hv_soc_pct')} unit="%" />
				<Tile label="Fuel" reading={live.get('fuel_pct')} unit="%" />
				{#if lamp.kind === 'live'}
					<Tile label="Lights" reading={lamp} value={lights[lamp.text ?? ''] ?? lamp.text} />
				{/if}
			</dl>
			{#if belts.length}
				<p class="belts">
					{#each belts as { name, worn } (name)}
						<span class={{ warn: worn === 'off' && live.driving }}>{name}’s belt is {worn}</span>
					{/each}
				</p>
			{/if}
			{#if tires.some(({ key }) => live.has(key))}
				<dl class="tires">
					{#each tires as { key, label } (key)}
						<Tile {label} reading={live.get(key)} unit="bar" decimals={1} />
					{/each}
				</dl>
			{/if}
		{/if}
	</div>
</div>

<style>
	.car {
		display: grid;
		height: 100%;
		grid-template:
			'total' auto 'stage' minmax(240px, 1fr)
			'doors' auto 'facts' auto / minmax(0, 1fr);
	}
	.total {
		--total: 68px;
		grid-area: total;
	}
	.stage {
		grid-area: stage;
		min-height: 0;
		margin: 0 calc(-1 * var(--gap));
	}
	.doors {
		grid-area: doors;
		padding-bottom: 20px;
		font-size: 21px;
		text-align: center;
	}
	.doors.warn {
		font-weight: 600;
	}
	.facts {
		grid-area: facts;
	}
	.tiles,
	.tires {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 36px;
		padding: 16px 0 18px;
		border-top: 1px solid var(--line);
	}
	.tires {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}
	.belts {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 24px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
		color: var(--quiet);
	}

	@media (orientation: landscape) {
		.car {
			column-gap: 28px;
			grid-template:
				'stage total' auto
				'stage facts' minmax(0, 1fr)
				'doors facts' auto
				/ minmax(0, 1.35fr) minmax(0, 1fr);
		}
		.total {
			--total: 58px;
			padding-bottom: 20px;
		}
		.stage {
			margin: -44px 0 0 calc(-1 * var(--gap));
		}
		.tiles,
		.tires {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
			gap: 12px 20px;
			padding: 14px 0;
		}
		.tires {
			grid-template-columns: 1fr 1fr;
		}
		.facts {
			overflow: hidden auto;
		}
		.doors {
			padding-bottom: 14px;
		}
	}
</style>
