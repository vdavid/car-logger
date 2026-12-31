<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Anchor } from '../car/labels';
	import { detailed } from '../car/detailed';
	import type { Live } from '../live.svelte';
	import { kilowatts } from '../logic/energy';
	import { ago, number, numberOr } from '../logic/format';
	import { partTemperatures } from '../logic/parts';
	import { freshness } from '../logic/trace';
	import { hotCoolant } from '../logic/troubles';
	import Machinery from '../ui/Machinery.svelte';
	import Notice from '../ui/Notice.svelte';
	import PowerBar from '../ui/PowerBar.svelte';
	import Segments from '../ui/Segments.svelte';
	import Tile from '../ui/Tile.svelte';

	interface Props {
		live: Live;
		host?: Attachment<HTMLElement>;
		/** The parts whose names the picture can show. */
		places: Anchor[];
		/** The picture shows only what turns. A tap on it changes that too. */
		alone: boolean;
	}
	let { live, host, places, alone = $bindable() }: Props = $props();
	const power = $derived(live.power);
	const known = $derived(live.energy.state !== 'unknown');
	const speed = $derived(live.get('speed_kmh'));
	const rpm = $derived(live.get('rpm'));
	const turning = $derived(rpm.kind !== 'missing' && !!rpm.num);
	const coolant = $derived(live.get('coolant_c'));
	const current = $derived(live.get('hv_current_a'));
	const age = $derived(current.kind === 'missing' ? 0 : current.age);
	/** Three seconds is what the phone aims for. */
	const aged = $derived(known && age > 3500);
	const fresh = $derived(freshness(age));
	/** A live temperature is at its part in the picture. The others still get a tile. */
	const temperatures = $derived(
		partTemperatures.filter(
			({ key, part }) => live.get(key).kind !== 'live' || !places.some(({ text }) => text === part)
		)
	);
</script>

<div class="energy">
	{#if live.driving}
		<p class={['speed', { old: speed.kind === 'old' }]}>{numberOr(speed)}<span>km/h</span></p>
	{/if}

	<div class="stage" {@attach host}></div>

	<div class="below">
		{#if live.words.message}
			<Notice {live} />
		{:else}
			<section style:opacity={known ? 0.4 + 0.6 * fresh : undefined}>
				<h1 class="tone-{power.tone}">{power.title}</h1>
				<p class="note">
					{#if power.kw}<b>{kilowatts(power.kw)}</b>{/if}
					{aged ? `${power.note}, ${ago(age)}` : power.note}
				</p>
				{#if known}<PowerBar {power} />{/if}
			</section>
			{#if detailed && !live.driving}
				<Segments
					options={[
						{ value: 'car', label: 'Whole car', icon: 'car' },
						{ value: 'drivetrain', label: 'Drivetrain', icon: 'engine' }
					]}
					chosen={alone ? 'drivetrain' : 'car'}
					onchoose={(what) => (alone = what === 'drivetrain')}
				/>
			{/if}
			{#if detailed && alone}<Machinery {live} />{:else}
				<dl>
					<Tile label="Charge" icon="battery-3" reading={live.get('hv_soc_pct')} unit="%" />
					<Tile
						label="Engine"
						icon="engine"
						reading={rpm}
						value={rpm.kind !== 'missing' && rpm.num
							? number(Math.round(rpm.num / 10) * 10)
							: 'Off'}
						unit={turning ? 'rpm' : undefined}
					/>
					<Tile
						label="Coolant"
						icon="temperature"
						reading={coolant}
						unit="°C"
						warn={coolant.kind !== 'missing' && (coolant.num ?? 0) >= hotCoolant}
					/>
					{#each temperatures as { key, part, icon } (key)}
						<Tile label={part} {icon} reading={live.get(key)} unit="°C" />
					{/each}
				</dl>
			{/if}
		{/if}
	</div>
</div>

<style>
	.energy {
		display: grid;
		height: 100%;
		grid-template: 'speed' auto 'stage' minmax(260px, 1fr) 'below' auto / minmax(0, 1fr);
	}
	.speed {
		grid-area: speed;
		font-size: 64px;
		font-weight: 500;
		line-height: 1;
		letter-spacing: -0.03em;
	}
	.speed span {
		margin-left: 8px;
		color: var(--quiet);
		font-size: 19px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.stage {
		grid-area: stage;
		min-height: 0;
		margin: 0 calc(-1 * var(--gap));
	}
	.below {
		grid-area: below;
	}
	h1 {
		font-size: 30px;
		font-weight: 600;
		line-height: 1.2;
	}
	.note {
		padding: 2px 0 12px;
		color: var(--quiet);
		font-size: 19px;
	}
	b {
		color: var(--ink);
		font-weight: 600;
	}
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 12px 36px;
		padding: 18px 0 16px;
	}

	@media (orientation: landscape) {
		.energy {
			column-gap: 28px;
			grid-template: 'stage speed' auto 'stage below' minmax(0, 1fr) / minmax(0, 1.55fr) minmax(
					0,
					1fr
				);
		}
		.stage {
			margin: -44px 0 0 calc(-1 * var(--gap));
		}
		.below {
			align-self: center;
		}
		h1 {
			font-size: 28px;
		}
		dl {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: 12px 20px;
		}
	}
</style>
