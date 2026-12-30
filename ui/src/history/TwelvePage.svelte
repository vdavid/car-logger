<script lang="ts">
	import type { Live } from '../live.svelte';
	import { ago, number } from '../logic/format';
	import { degrees, within, type Drive, type Span } from '../logic/history';
	import {
		adapterOff,
		chargingVolts,
		ownChecks,
		restedMs,
		restingOf,
		type OwnVolts
	} from '../logic/twelveVolts';
	import { clockTime, dayInText, duration } from '../logic/trips';
	import Heading from '../ui/Heading.svelte';
	import Segments from '../ui/Segments.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import DrivePicker from './DrivePicker.svelte';
	import Entries from './Entries.svelte';
	import HistoryChart, { type Dot, type Line } from './HistoryChart.svelte';
	import Source from './Source.svelte';
	import { spans } from './past';
	import './history.css';

	let { live, onclose }: { live: Live; onclose: () => void } = $props();
	const drives = $derived((live.history?.drives ?? []).filter(({ v12 }) => v12));
	const adapter = $derived(live.history?.adapter ?? []);
	const off = $derived(adapterOff(adapter));
	const pairs = $derived(adapter.filter(({ carMv }) => carMv !== undefined).length);
	const resting = $derived(restingOf(adapter));
	const rested = $derived(resting.findLast(({ since }) => since >= restedMs));
	const checks = $derived(ownChecks(live.records));

	const volts = $derived(live.last('battery_12v'));
	const value = $derived(volts.kind === 'missing' ? undefined : volts.num);
	const temperature = $derived(live.last('battery_12v_c'));
	const lastC = $derived(
		temperature.kind === 'missing'
			? degrees(drives.findLast(({ batteryC }) => batteryC)?.batteryC)
			: temperature.num
	);

	let span = $state<Span>('month');
	const detailed = $derived(drives.filter(({ v12 }) => v12!.points.length));
	let driveId = $state<string>();
	const drive = $derived(detailed.find(({ id }) => id === driveId) ?? detailed.at(-1));

	const start = $derived(span === 'month' ? live.now - 30 * 24 * 3_600_000 : -Infinity);
	const inSpan = $derived(within(drives, span, live.now));
	/** Over months, only what says something. A drive is thinner than a pixel then too, so the tint would cover everything. */
	const isLong = $derived(
		span === 'all' && live.now - Math.min(...drives.map(({ from }) => from)) > 60 * 24 * 3_600_000
	);
	const shownRests = $derived(
		resting.filter(({ at, since }) => at >= start && (!isLong || since >= restedMs))
	);
	/** At noon, since the log has no time. */
	const shownChecks = $derived(
		checks.flatMap(({ on, volts }) => {
			const at = Math.min(live.now, Date.parse(`${on}T12:00`));
			return volts && at >= start ? [{ at, on, volts }] : [];
		})
	);

	const mean = ({ v12 }: Drive) => v12!.sum / v12!.n / 1000;
	const day = (at: number) => dayInText(at, live.now);
	const when = (at: number) => `${day(at)}, ${clockTime(at)}`;
	const percent = ([low, high]: [number, number]) =>
		low === high ? `${low}%` : `${low} to ${high}%`;
	const names: [keyof OwnVolts, string][] = [
		['accessory', 'first press'],
		['on', 'second press'],
		['load', 'everything on'],
		['ready', 'READY']
	];
	const inWords = (volts: OwnVolts) =>
		names
			.flatMap(([kind, name]) =>
				volts[kind] === undefined ? [] : [`${name} ${number(volts[kind], 1)} V`]
			)
			.join(', ');

	const stops = $derived.by((): { at: number; value: string; words: string }[] => {
		if (span === 'drive')
			return (drive?.v12?.points ?? []).map(([at, mv]) => ({
				at,
				value: `${number(mv / 1000, 2)} V`,
				words: `${clockTime(at)}, ${mv / 1000 >= chargingVolts ? 'charging' : 'on, and not charging'}`
			}));
		return [
			...inSpan.map((drive) => ({
				at: (drive.from + drive.to) / 2,
				value: `${number(mean(drive), 2)} V`,
				words: `${when(drive.from)}, charging on a drive`
			})),
			...shownRests.map(({ at, volts, since, full }) => ({
				at,
				value: `${number(volts, 1)} V`,
				words: `${when(at)}, ${full ? `rested, about ${percent(full)} full` : `${duration(since)} after the car was on`}`
			})),
			...shownChecks.map(({ at, on, volts }) => ({
				at,
				value: 'Your check',
				words: `${on}: ${inWords(volts)}`
			}))
		].sort((a, b) => a.at - b.at);
	});
	let pickedAt = $state<number>();
	const picked = $derived(stops.find(({ at }) => at === pickedAt) ?? stops.at(-1));

	/** Over two and a half silent minutes break the line, and so does the time between two drives. */
	const lines = $derived.by((): Line[] => {
		const points = drive?.v12?.points ?? [];
		return [
			{
				color: 'var(--use)',
				width: span === 'drive' ? undefined : 3.4,
				points:
					span === 'drive'
						? points.flatMap(([at, mv], i) => {
								const point = { at, value: mv / 1000 };
								return i && at - points[i - 1][0] > 150_000 ? [{ at: at - 1 }, point] : [point];
							})
						: inSpan.flatMap((drive) => [
								{ at: drive.from, value: mean(drive) },
								{ at: drive.to, value: mean(drive) },
								{ at: drive.to + 1 }
							])
			}
		];
	});
	const dots = $derived<Dot[]>(
		span === 'drive'
			? []
			: [
					...shownRests.map(({ at, volts, since }) => ({
						at,
						value: volts,
						color: 'var(--ink)',
						ring: since < restedMs
					})),
					...shownChecks.flatMap(({ at, volts }) =>
						Object.values(volts).map((value) => ({ at, value, color: 'var(--point)' }))
					)
				]
	);
	const from = $derived(
		span === 'drive'
			? (drive?.from ?? 0)
			: Math.min(...stops.map(({ at }) => at), ...inSpan.map(({ from }) => from))
	);
	const to = $derived(span === 'drive' ? (drive?.to ?? 1) : live.now);

	const warmth = $derived(
		inSpan.flatMap((drive) => {
			const [own, outside] = [degrees(drive.batteryC), degrees(drive.outsideC)];
			return own === undefined && outside === undefined
				? []
				: [{ at: (drive.from + drive.to) / 2, own, outside }];
		})
	);
	let warmAt = $state<number>();
	const warm = $derived(warmth.find(({ at }) => at === warmAt) ?? warmth.at(-1));
</script>

<Sheet title="12 V battery" back {onclose}>
	<div class="history">
		<Source history={live.history} now={live.now} />
		<div class="columns">
			<section>
				{#if value !== undefined}
					<h1>{number(value, 1)}<span>V</span></h1>
					<p class="words">
						Measured at the OBD port, {volts.kind === 'old' ? ago(volts.age) : 'now'}{lastC ===
						undefined
							? ''
							: `, battery at ${number(lastC)} °C`}.
						{value >= chargingVolts
							? 'That’s what the car charges it with, so it says little about how full it is.'
							: 'Nothing charges it, and the car’s electronics draw from it. At rest it has more.'}
					</p>
				{/if}
				<p class="words small">
					Since version 0.14.0, the adapter measures it. Before, the car told it, so the line over
					time may have a step there{off !== undefined && Math.abs(off) >= 0.05
						? `: the adapter reads ${number(Math.abs(off), 1)} V too ${off < 0 ? 'low' : 'high'}`
						: ''}.
				</p>
				<Heading text="How full it is" />
				{#if rested?.full}
					<p class="picked">
						<b>About {percent(rested.full)}</b>
						<span>{number(rested.volts, 1)} V, {when(rested.at)}</span>
					</p>
					<p class="words small">
						After {duration(rested.since)} of rest, by two battery makers’ tables for AGM batteries. So
						it’s right only if yours is one, and it’s a range since the adapter counts in tenths of a
						volt.
						{#if Math.abs(off!) >= 0.05}It reads {number(Math.abs(off!), 1)} V too {off! < 0
								? 'low'
								: 'high'} compared with the car, which is corrected here.{/if}
					</p>
				{:else if rested}
					<p class="picked">
						<b>{number(rested.volts, 1)} V at rest</b>
						<span>{when(rested.at)}</span>
					</p>
					<p class="words small">
						No percentage yet: the adapter measured this, and it may be off by a volt. That takes
						three comparisons with the car’s own number, and there {pairs === 1
							? 'is one'
							: `are ${pairs || 'none'}`} so far. Each time the app connects with the car already on,
						it makes one.
					</p>
				{:else}
					<p class="words">Unknown. Its voltage tells that only after four hours of rest.</p>
				{/if}
				<p class="words small">
					To catch it at rest, open the app next to the car before switching the car on. The app
					then reads the adapter’s own voltmeter once, and the car doesn’t notice.
				</p>
			</section>

			<section>
				<Heading text="Over time" />
				<Segments options={spans} chosen={span} onchoose={(value) => (span = value)} />
				{#if span === 'drive' && drive}
					<DrivePicker
						drives={detailed}
						{drive}
						now={live.now}
						onpick={(id) => ((driveId = id), (pickedAt = undefined))}
					/>
				{/if}
				{#if picked}
					<p class="picked"><b>{picked.value}</b><span>{picked.words}</span></p>
					<HistoryChart
						label="12 V battery over time"
						said="{picked.value}, {picked.words}"
						{lines}
						{dots}
						bands={span === 'drive' || isLong ? [] : inSpan}
						{from}
						{to}
						stops={stops.map(({ at }) => at)}
						at={picked.at}
						onpick={(at) => (pickedAt = at)}
						least={0.5}
					/>
					{#if span === 'drive'}
						<p class="legend">Volts, one reading a minute</p>
					{:else}
						<p class="legend">
							<i class="drives"></i>Drives{#if shownRests.length}<i class="rest"
								></i>Rested{#if !isLong}<i class="ring"></i>Just off{/if}{/if}{#if shownChecks.length}<i
									class="own"
								></i>Your checks{/if}
						</p>
					{/if}
				{:else if live.history}
					<p class="words">Nothing in this time yet.</p>
				{/if}

				{#if warm && warmth.length > 1 && span !== 'drive'}
					<p class="picked">
						<b>{number(warm.own ?? warm.outside!)} °C</b>
						<span>
							{[
								warm.own === undefined ? 'outside' : 'at the battery',
								warm.own !== undefined &&
									warm.outside !== undefined &&
									`${number(warm.outside)} °C outside`,
								day(warm.at)
							]
								.filter(Boolean)
								.join(', ')}
						</span>
					</p>
					<HistoryChart
						label="Temperature over time"
						said="{number(warm.own ?? warm.outside!)} degrees, {when(warm.at)}"
						lines={[
							{
								points: warmth.map(({ at, outside }) => ({ at, value: outside })),
								color: 'var(--quiet)',
								width: 1.6,
								opacity: 0.7
							},
							{ points: warmth.map(({ at, own }) => ({ at, value: own })), color: 'var(--ink)' }
						]}
						{from}
						{to}
						stops={warmth.map(({ at }) => at)}
						at={warm.at}
						onpick={(at) => (warmAt = at)}
						least={8}
						height={150}
					/>
					<p class="legend"><i class="rest"></i>At the battery<i class="others"></i>Outside</p>
					<p class="words small">
						A cold battery takes a higher charging voltage and drops more under load, so compare
						similar temperatures.
					</p>
				{/if}

				{#if checks.length}
					<Heading text="Your checks, from the service log" />
					<ul>
						{#each checks.toReversed() as { on, volts, entry } (entry)}
							<li>
								<b>{on}</b>
								<p>
									{volts
										? inWords(volts)
										: 'It isn’t clear which number is what, so it’s not in the chart.'}
								</p>
								<Entries entries={[entry]} />
							</li>
						{/each}
					</ul>
					<p class="words small">
						“Everything on” says the most about its age: a tired battery drops further. Compare
						checks in similar cold.
					</p>
				{/if}
			</section>
		</div>
	</div>
</Sheet>

<style>
	ul {
		padding: 0 0 10px;
		list-style: none;
	}
	li {
		padding: 12px 0 0;
		border-top: 1px solid var(--line);
	}
	li b {
		font-weight: 500;
	}
	li p {
		color: var(--quiet);
		font-size: 15px;
	}
	.drives {
		background: var(--use);
	}
	.rest,
	.ring,
	.own {
		border-radius: 50% !important;
	}
	.rest {
		background: var(--ink);
	}
	.ring {
		border: 2px solid var(--ink);
	}
	.own {
		background: var(--point);
	}
</style>
