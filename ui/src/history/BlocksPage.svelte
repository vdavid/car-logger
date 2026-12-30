<script lang="ts">
	import type { Live } from '../live.svelte';
	import {
		allBlocks,
		buckets,
		chargeApart,
		compare,
		moves,
		resistances,
		rowsOf,
		spreadOver,
		sumOf
	} from '../logic/blocks';
	import { ago, number, plural } from '../logic/format';
	import { degrees, within, type Doing, type Span } from '../logic/history';
	import { clockTime, dayInText, dayName } from '../logic/trips';
	import Heading from '../ui/Heading.svelte';
	import Segments from '../ui/Segments.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import HistoryChart, { type Line } from './HistoryChart.svelte';
	import DrivePicker from './DrivePicker.svelte';
	import { spans } from './past';
	import Source from './Source.svelte';
	import './history.css';

	let { live, onclose }: { live: Live; onclose: () => void } = $props();
	const drives = $derived(live.history?.drives ?? []);

	/** All eight of one answer. The phone shows the newest, and the history has the one before the car went off. */
	const now = $derived.by(() => {
		const read = allBlocks.map((block) => live.last(`hv_block_${block}_v`));
		const mv = read.flatMap((it) => (it.kind === 'missing' || !it.num ? [] : [it.num * 1000]));
		const isLive = read.every(({ kind }) => kind === 'live');
		const newest = read[0].kind === 'missing' ? -Infinity : live.now - read[0].age;
		const stored = drives.findLast(({ blocks }) => blocks)?.blocks?.last;
		if (mv.length === allBlocks.length && (!stored || newest >= stored.at)) {
			const amps = live.get('hv_current_a');
			const charge = live.last('hv_soc_pct');
			return {
				mv,
				at: newest,
				isLive,
				amps: amps.kind === 'live' && isLive ? amps.num : undefined,
				percent: charge.kind === 'missing' ? undefined : charge.num
			};
		}
		return stored && { ...stored, isLive: false };
	});
	const ohm = $derived(resistances(drives));
	const liveOhm = $derived.by(() => {
		const read = allBlocks.map((block) => live.last(`hv_block_${block}_mohm`));
		const all = read.flatMap((it) => (it.kind === 'missing' || !it.num ? [] : [it.num]));
		return all.length === allBlocks.length ? all : undefined;
	});
	const rows = $derived(now && rowsOf(now.mv, liveOhm ?? ohm.last?.mohm));
	/** The same array until a value changes, or the picture would be drawn every second. */
	const shadeKey = $derived(rows?.map(({ off }) => off.toFixed(1)).join(' '));
	const shades = $derived(shadeKey?.split(' ').map(Number));
	const weakest = $derived(rows?.reduce((low, row) => (row.volts < low.volts ? row : low)));
	const strongest = $derived(rows?.reduce((high, row) => (row.volts > high.volts ? row : high)));
	const apart = $derived(rows ? strongest!.volts - weakest!.volts : 0);

	let chosen = $state<number>();
	const selected = $derived(chosen ?? 1);
	// It starts with the lowest one, and stays there: under a changing load, another one is the lowest every few seconds.
	$effect(() => {
		if (chosen === undefined && weakest) chosen = weakest.block;
	});

	let span = $state<Span>('month');
	let doing = $state<Doing>('rest');
	const doings = [
		{ value: 'rest', label: 'Resting' },
		{ value: 'work', label: 'Working' },
		{ value: 'charge', label: 'Charging' }
	] as const;

	const detailed = $derived(drives.filter(({ blocks }) => blocks?.answers.length));
	let driveId = $state<string>();
	const drive = $derived(detailed.find(({ id }) => id === driveId) ?? detailed.at(-1));
	const inSpan = $derived(
		span === 'drive' ? (drive ? [drive] : []) : within(drives, span, live.now)
	);
	const compared = $derived(compare(sumOf(inSpan, doing)));
	const reach = $derived(Math.max(10, ...(compared?.off ?? []).map(Math.abs)));
	const move = $derived(moves(inSpan, selected));

	const mv = (value: number) =>
		`${value > 0.05 ? '+' : ''}${number(value, Math.abs(value) < 10 ? 1 : 0)} mV`;
	const load = (amps: number | undefined) =>
		amps === undefined
			? undefined
			: Math.abs(amps) <= 5
				? 'resting'
				: amps > 0
					? `giving ${number(amps)} A`
					: `taking in ${number(-amps)} A`;

	/** The picked block over the others. */
	const linesOf = (points: { at: number; values?: number[] }[]): Line[] =>
		[...allBlocks.filter((block) => block !== selected), selected].map((block) => ({
			points: points.map(({ at, values }) => ({ at, value: values?.[block - 1] })),
			color: block === selected ? 'var(--point)' : 'var(--quiet)',
			width: block === selected ? 2.8 : 1.4,
			opacity: block === selected ? 1 : 0.5
		}));

	const answers = $derived(drive?.blocks?.answers ?? []);
	/** Silence of over two and a half minutes is a gap. */
	const driven = $derived(
		answers.flatMap(({ at, mv: all }, i) => {
			const point = { at, values: all.map((it) => it / 1000) as number[] | undefined };
			return i && at - answers[i - 1].at > 150_000
				? [{ at: at - 1, values: undefined }, point]
				: [point];
		})
	);
	let answerAt = $state<number>();
	const answer = $derived(answers.find(({ at }) => at === answerAt) ?? answers.at(-1));

	const long = $derived(
		buckets(inSpan.filter(({ blocks }) => blocks)).map((bucket) => ({
			...bucket,
			compared: compare(sumOf(bucket.drives, doing)),
			spread: spreadOver(bucket.drives)
		}))
	);
	const offs = $derived(long.filter((bucket) => bucket.compared));
	let offAt = $state<number>();
	const off = $derived(offs.find(({ at }) => at === offAt) ?? offs.at(-1));
	let spreadAt = $state<number>();
	const spread = $derived(long.find(({ at }) => at === spreadAt) ?? long.at(-1));
	const ohms = $derived(
		ohm.points.filter(({ at }) => span === 'all' || live.now - at <= 30 * 24 * 3_600_000)
	);
	/** A summer without a drive as cold as the last one is a gap. */
	const ohmLine = $derived(
		ohms.flatMap(({ at, mohm }, i) => {
			const point = { at, values: mohm as number[] | undefined };
			return i && at - ohms[i - 1].at > 30 * 24 * 3_600_000
				? [{ at: at - 1, values: undefined }, point]
				: [point];
		})
	);
	let ohmAt = $state<number>();
	const ohmPoint = $derived(ohms.find(({ at }) => at === ohmAt) ?? ohms.at(-1));
	const when = ({ from, to, drives }: { from: number; to: number; drives: unknown[] }) => {
		const [first, last] = [from, to].map((at) => dayInText(at, live.now));
		return `${first === last ? first : `${first} – ${last}`}, ${plural(drives.length, 'drive', 'drives')}`;
	};
	const words: Record<Doing, string> = {
		rest: 'while the battery rested',
		work: 'while it worked',
		charge: 'while it charged'
	};
</script>

<Sheet title="Hybrid battery" back {onclose}>
	<div class="history">
		<Source history={live.history} now={live.now} />
		{#if rows && now}
			<div class="columns">
				<section>
					<div class="picture">
						{#await import('../battery/BatteryView.svelte') then { default: BatteryView }}
							<BatteryView off={shades} {selected} onselect={(block) => (chosen = block)} />
						{/await}
					</div>
					<p class="words small">
						Lighter blocks have a higher voltage. Which block sits where is assumed: Toyota doesn’t
						say.
					</p>
					<h1>{number(apart, 2)}<span>V apart</span></h1>
					<p class="words">
						{[
							now.isLive ? 'Now' : `${dayName(now.at, live.now)}, ${clockTime(now.at)}`,
							load(now.amps),
							now.percent !== undefined && `battery at ${number(now.percent)}%`
						]
							.filter(Boolean)
							.join(', ')}
					</p>
				</section>

				<section class="list">
					<ul>
						{#each rows as { block, volts, perCell, off, mohm } (block)}
							<li>
								<button
									aria-pressed={block === selected}
									aria-label="Block {block}, {number(volts, 2)} V"
									onclick={() => (chosen = block)}
								>
									<i>{block}</i>
									<b>{number(volts, 2)} V</b>
									<span class="off">{mv(off)}</span>
									<small>
										{number(perCell, 3)} V per cell{#if mohm !== undefined}, {number(mohm)} mΩ{/if}
									</small>
								</button>
							</li>
						{/each}
					</ul>
					<p class="words small">
						{now.isLive ? 'Read just now' : `Read ${ago(live.now - now.at)}`}, all in one answer.
						The mV say how far each is from the middle of the eight.
					</p>
					<p class="words small">
						Each block is seven cells in a row, 56 in all. The car tells only the blocks, so “per
						cell” is the block divided by seven, and one weak cell can hide in it.
					</p>
					<p class="words small">
						There’s no percentage per block: Toyota hasn’t published how full this cell is at which
						voltage, and it only counts at rest. Similar cells lose about 0.06 V per block for each
						percent, so 10 mV between two resting blocks is about {number(chargeApart(0.01), 1)}% of
						charge.
					</p>
				</section>

				<section>
					<Heading text="How they differ" />
					<Segments options={spans} chosen={span} onchoose={(value) => (span = value)} />
					{#if span === 'drive' && drive}
						<DrivePicker
							drives={detailed}
							{drive}
							now={live.now}
							onpick={(id) => ((driveId = id), (answerAt = undefined))}
						/>
					{/if}
					<div class="doing">
						<Segments options={doings} chosen={doing} onchoose={(value) => (doing = value)} />
					</div>
					{#if compared}
						<div
							class="bars"
							role="img"
							aria-label="Distance of each block from the middle {words[doing]}: {compared.off
								.map((it, i) => `block ${i + 1} ${mv(it)}`)
								.join(', ')}"
						>
							{#each compared.off as value, i (i)}
								<div class={{ selected: i + 1 === selected }}>
									<i
										style:height="{(Math.abs(value) / reach) * 46}%"
										style:top={value < 0 ? '50%' : undefined}
										style:bottom={value < 0 ? undefined : '50%'}
									></i>
									<small>{i + 1}</small>
								</div>
							{/each}
						</div>
						<p class="words">
							Block {selected} is {mv(compared.off[selected - 1])} from the middle {words[doing]},
							and the lowest of the eight in {number(compared.low[selected - 1])}% of {plural(
								compared.n,
								'answer',
								'answers'
							)}.
						</p>
					{:else}
						<p class="words">
							{live.history ? 'Nothing was read' : 'Waiting for what was read'}
							{words[doing]}{span === 'month'
								? ' in these 30 days'
								: span === 'drive'
									? ' on this drive'
									: ' yet'}.
						</p>
					{/if}
					{#if move.sag !== undefined || move.rise !== undefined}
						<p class="words">
							{#if move.sag !== undefined}Compared with resting, it moves {mv(move.sag)} against the others
								under load{/if}{#if move.rise !== undefined}{move.sag === undefined
									? 'Compared with resting, it moves'
									: ' and'}
								{mv(move.rise)} while charging{/if}.
						</p>
					{/if}
					<p class="words small">
						Down under load and up while charging means more resistance than the others. Lower in
						all three means less charge. A distance that grows over months says more than its size.
						Toyota’s limit for this battery wasn’t found, so nothing here is called bad.
					</p>
				</section>

				<section>
					<Heading text="Over time" />
					{#if span === 'drive'}
						{#if drive && answer}
							<p class="picked">
								<b>{number(answer.mv[selected - 1] / 1000, 2)} V</b>
								<span>
									Block {selected}, {[
										clockTime(answer.at),
										load(answer.amps),
										answer.percent !== undefined && `${number(answer.percent)}%`
									]
										.filter(Boolean)
										.join(', ')}
								</span>
							</p>
							<HistoryChart
								label="Block voltages on this drive"
								said="{clockTime(answer.at)}, {number(answer.mv[selected - 1] / 1000, 2)} V"
								lines={linesOf(driven)}
								from={drive.from}
								to={drive.to}
								stops={answers.map(({ at }) => at)}
								at={answer.at}
								onpick={(at) => (answerAt = at)}
								least={0.2}
							/>
							<p class="legend">
								Volts per block, one answer a minute. All of them go down under load and up while
								charging.
							</p>
						{:else}
							<p class="words">There’s no drive with block voltages yet.</p>
						{/if}
					{:else if long.length < 2}
						<p class="words">
							{long.length
								? 'There’s one day so far. From the second on, lines show how the blocks change.'
								: 'No drive in this time has block voltages yet.'}
						</p>
					{:else}
						{#if off?.compared && offs.length > 1}
							<p class="picked">
								<b>{mv(off.compared.off[selected - 1])}</b>
								<span>Block {selected} {words[doing]}, {when(off)}</span>
							</p>
							<HistoryChart
								label="Distance from the middle over time"
								said="{when(off)}, {mv(off.compared.off[selected - 1])}"
								lines={linesOf(offs.map(({ at, compared }) => ({ at, values: compared!.off })))}
								from={long[0].at}
								to={long[long.length - 1].at}
								stops={offs.map(({ at }) => at)}
								at={off.at}
								onpick={(at) => (offAt = at)}
								least={20}
								base={0}
							/>
							<p class="legend">
								<i style:background="var(--point)"></i>Block {selected}<i class="others"></i>The
								others, in mV from the middle
							</p>
						{/if}
						{#if spread?.spread}
							<p class="picked">
								<b>{number(spread.spread.mean, 2)} V apart</b>
								<span>on average, {number(spread.spread.max, 2)} V at most, {when(spread)}</span>
							</p>
							<HistoryChart
								label="Lowest to highest block over time"
								said="{when(spread)}, {number(spread.spread.mean, 2)} V"
								lines={[
									{
										points: long.map(({ at, spread }) => ({ at, value: spread?.max })),
										color: 'var(--quiet)',
										width: 1.4,
										opacity: 0.7
									},
									{
										points: long.map(({ at, spread }) => ({ at, value: spread?.mean })),
										color: 'var(--ink)'
									}
								]}
								from={long[0].at}
								to={long[long.length - 1].at}
								stops={long.map(({ at }) => at)}
								at={spread.at}
								onpick={(at) => (spreadAt = at)}
								least={0.05}
								base={0}
								height={150}
							/>
							<p class="legend">
								<i style:background="var(--ink)"></i>Average<i class="others"></i>Most, in volts
								from the lowest to the highest block
							</p>
						{/if}
					{/if}
					<Heading text="Resistance" />
					{#if ohm.constant}
						<p class="words">
							The car has said {number(ohm.last!.mohm[0])} mΩ for every block on every drive so far. That’s
							probably a fixed number and no measurement, so the differences above tell more.
						</p>
					{:else if ohmPoint && ohms.length > 1}
						<p class="picked">
							<b>{number(ohmPoint.mohm[selected - 1])} mΩ</b>
							<span>
								Block {selected}, {dayInText(ohmPoint.at, live.now)}{#if ohmPoint.c !== undefined},
									battery at {number(ohmPoint.c)} °C{/if}
							</span>
						</p>
						<HistoryChart
							label="Resistance over time"
							said="{dayName(ohmPoint.at, live.now)}, {number(
								ohmPoint.mohm[selected - 1]
							)} milliohms"
							lines={linesOf(ohmLine)}
							from={ohms[0].at}
							to={ohms[ohms.length - 1].at}
							stops={ohms.map(({ at }) => at)}
							at={ohmPoint.at}
							onpick={(at) => (ohmAt = at)}
							least={4}
							height={150}
						/>
						<p class="legend">
							Only drives with the battery within 5 °C of the last one ({number(ohm.c!)} °C), since the
							cold raises it.
						</p>
					{:else if ohm.last}
						<p class="words">
							{ohm.last.mohm.map((it) => number(it)).join(', ')} mΩ, for blocks 1 to 8. A line needs two
							drives in this time with the battery about as warm.
						</p>
					{:else}
						<p class="words">The car hasn’t told it yet.</p>
					{/if}
					{#if degrees(drives.at(-1)?.hybridC) !== undefined}
						<p class="words small">
							The battery had {number(degrees(drives.at(-1)!.hybridC)!)} °C on the last drive, at one
							sensor. Where in the battery that sits isn’t known.
						</p>
					{/if}
				</section>
			</div>
		{:else if live.history}
			<p class="words">
				The car hasn’t told its block voltages yet. They come with the next drive, about every ten
				seconds.
			</p>
		{/if}
	</div>
</Sheet>

<style>
	/* Its room, before the 3D code is there. */
	.picture {
		min-height: 230px;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li button {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) auto;
		align-items: center;
		align-content: center;
		gap: 0 12px;
		width: 100%;
		min-height: 60px;
		padding: 6px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	li i {
		display: grid;
		grid-row: 1 / 3;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--raised);
		font-style: normal;
		font-size: 15px;
		font-weight: 600;
	}
	li [aria-pressed='true'] i {
		background: var(--point);
		color: var(--page);
	}
	li b {
		font-size: 19px;
		font-weight: 500;
	}
	li small {
		grid-column: 2 / 4;
		color: var(--quiet);
		font-size: 15px;
	}
	.off {
		color: var(--quiet);
	}
	.doing {
		padding-top: 8px;
	}
	.bars {
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		gap: 8px;
		height: 150px;
		margin: 16px 0 30px;
		background: linear-gradient(var(--line), var(--line)) 0 50% / 100% 1px no-repeat;
	}
	.bars div {
		position: relative;
	}
	.bars i {
		position: absolute;
		inset-inline: 15%;
		min-height: 2px;
		border-radius: 3px;
		background: var(--quiet);
	}
	.bars small {
		position: absolute;
		inset: auto 0 -24px;
		color: var(--quiet);
		font-size: 14px;
		text-align: center;
	}
	.bars .selected i {
		background: var(--point);
	}
	.bars .selected small {
		color: var(--point);
	}
</style>
