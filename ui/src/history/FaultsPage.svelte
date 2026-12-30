<script lang="ts">
	import type { Live } from '../live.svelte';
	import {
		clearings,
		daysAround,
		entriesAbout,
		episodes,
		onlyInLog,
		type Episode
	} from '../logic/faultHistory';
	import { parseFaults } from '../logic/faultNames';
	import { ago, number, plural } from '../logic/format';
	import { clockTime, dayInText, dayName, duration } from '../logic/trips';
	import Heading from '../ui/Heading.svelte';
	import Row from '../ui/Row.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import Entries from './Entries.svelte';
	import Source from './Source.svelte';
	import './history.css';

	let { live, onclose }: { live: Live; onclose: () => void } = $props();
	const drives = $derived(live.history?.drives ?? []);
	const known = $derived(episodes(drives));
	const inLog = $derived(onlyInLog(live.records, known));

	const codes = $derived(live.last('fault_codes'));
	const now = $derived(codes.kind === 'missing' ? undefined : parseFaults(codes.text ?? ''));
	const checked = $derived(drives.filter((drive) => drive.codes.length));
	const checkedAt = $derived(
		codes.kind === 'missing' ? checked.at(-1)?.codes.at(-1)?.to : live.now - codes.age
	);

	const cleared = $derived(live.last('since_codes_cleared_km'));
	const odometer = $derived(live.last('odometer_km'));
	const clearedAt = $derived(
		cleared.kind === 'missing' || odometer.kind === 'missing'
			? undefined
			: (odometer.num ?? 0) - (cleared.num ?? 0)
	);
	const seen = $derived(clearings(drives).at(-1));
	const around = $derived(clearedAt === undefined ? {} : daysAround(clearedAt, live.records));

	const day = (at: number) => dayInText(at, live.now);
	const moment = (at: number) => `${day(at)}, ${clockTime(at)}`;
	/** Days from two on, and hours and minutes below. */
	const lasting = (ms: number) =>
		ms < 48 * 3_600_000 ? duration(ms) : `${number(Math.round(ms / 86_400_000))} days`;
	function active({ first, last, before, gone }: Episode): string {
		const seen =
			last > first ? `There for at least ${lasting(last - first)}` : 'Seen by a single check';
		return before === undefined
			? `${seen}. The first check ever had it already, so it may be older.`
			: `${seen}, and at most ${lasting((gone ?? live.now) - before)}.`;
	}

	const from = $derived(drives[0]?.from ?? live.now);
	const share = $derived((at: number) => ((at - from) / (live.now - from || 1)) * 100);
	const strip = $derived((code?: string) =>
		drives.map(({ from, to, codes }) => {
			const has = codes.some((run) =>
				code ? parseFaults(run.codes).some((fault) => fault.code === code) : run.codes
			);
			return {
				left: share(from),
				width: share(to) - share(from),
				kind: !codes.length ? 'silent' : has ? 'there' : 'clean'
			};
		})
	);
</script>

{#snippet timeline(code?: string)}
	<div class="strip" role="img" aria-label="When the car was asked, and what it said">
		{#each strip(code) as { left, width, kind }, i (i)}
			<i class={kind} style:left="{left}%" style:width="{width}%"></i>
		{/each}
	</div>
	<p class="ends"><span>{dayName(from, live.now)}</span><span>Now</span></p>
{/snippet}

<Sheet title="Fault codes" back {onclose}>
	<div class="history">
		<Source history={live.history} now={live.now} />
		<div class="columns">
			<section>
				{#if now?.length}
					<h1>{number(now.length)}<span>{now.length === 1 ? 'code' : 'codes'} now</span></h1>
				{:else}
					<h1>{now ? 'None' : 'Unknown'}</h1>
				{/if}
				<p class="words">
					{checkedAt === undefined
						? 'The car hasn’t been asked yet. The app asks on every drive.'
						: `The car was last asked ${ago(live.now - checkedAt)}.`}
				</p>
				{#if checked.length}
					{@render timeline()}
					<p class="legend">
						<i class="clean"></i>Asked, none<i class="there"></i>Asked, some<i class="gap"
						></i>Nobody asked
					</p>
					<p class="words small">
						Each line is a drive. Between two of them nobody asks, and the lines look wider than
						those moments were.
					</p>
				{/if}
				<dl>
					{#if checked.length}
						<Row
							label="Asked on"
							value={plural(checked.length, 'drive', 'drives')}
							note="Since {day(
								checked[0].from
							)}. The app asks at the start and every ten minutes, and only the engine’s and the hybrid system’s computers. Brakes, airbags, and the rest have codes of their own."
						/>
					{/if}
					{#if cleared.kind !== 'missing'}
						<Row
							label="Codes last cleared"
							value="{number(cleared.num ?? 0)} km ago"
							note={[
								clearedAt !== undefined && `At about ${number(clearedAt)} km.`,
								seen
									? `Between ${moment(seen.after)} and ${moment(seen.by)}.`
									: around.after && around.before
										? `By the fuel and service logs, between ${around.after} and ${around.before}.`
										: around.after && `By the fuel and service logs, after ${around.after}.`,
								'Disconnecting the 12 V battery can do that too.'
							]
								.filter(Boolean)
								.join(' ')}
						/>
					{/if}
				</dl>
			</section>

			<section>
				<Heading text="Codes so far" />
				{#if known.length}
					<ul>
						{#each known as episode (episode.code + episode.first)}
							<li>
								<b>{episode.name}</b><span>{episode.code}</span>
								<p>{active(episode)}</p>
								{@render timeline(episode.code)}
								<dl>
									<Row label="First seen" value={moment(episode.first)} />
									<Row
										label="Last seen"
										value={episode.gone === undefined ? 'Still there' : moment(episode.last)}
									/>
									{#if episode.gone !== undefined}
										<Row
											label="Gone by"
											value={moment(episode.gone)}
											note={episode.cleared
												? 'The codes were cleared in between.'
												: episode.cleared === false
													? 'It went away by itself: the codes weren’t cleared.'
													: 'Whether it was cleared or went away by itself isn’t known.'}
										/>
									{/if}
								</dl>
								{#if known.find(({ code }) => code === episode.code) === episode}
									<div><Entries entries={entriesAbout(episode.code, live.records)} /></div>
								{/if}
							</li>
						{/each}
					</ul>
				{:else if checked.length}
					<p class="words">
						None on {checked.length === 1 ? 'the one drive' : `any of the ${checked.length} drives`} that
						asked. If one comes, it stays here, with when it was first and last seen, and whether it was
						cleared or went away by itself.
					</p>
				{:else if live.history}
					<p class="words">The car hasn’t been asked yet, so nobody knows.</p>
				{/if}
				{#if inLog.length}
					<Heading text="Only in the service log" />
					<ul>
						{#each inLog as { fault, entries } (fault.code)}
							<li>
								<b>{fault.name}</b><span>{fault.code}</span>
								<div><Entries {entries} /></div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>
	</div>
</Sheet>

<style>
	.strip {
		position: relative;
		height: 26px;
		margin-top: 6px;
		border-radius: 6px;
		overflow: hidden;
	}
	/* Unknown looks like nothing sure. */
	.strip,
	.legend .gap {
		background: repeating-linear-gradient(-45deg, var(--line) 0 3px, var(--page) 3px 8px);
	}
	.strip i {
		position: absolute;
		inset-block: 0;
		min-width: 1px;
	}
	.clean {
		background: var(--charge);
	}
	.there {
		z-index: 1;
		background: var(--warn);
	}
	.silent {
		background: var(--old);
	}
	.ends {
		display: flex;
		justify-content: space-between;
		padding: 4px 0 8px;
		color: var(--quiet);
		font-size: 13px;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 0 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	li > * {
		grid-column: 1 / -1;
	}
	li > b {
		grid-column: 1;
		font-size: 21px;
		font-weight: 600;
	}
	li > span {
		grid-column: 2;
		color: var(--quiet);
	}
	li > p {
		color: var(--quiet);
	}
</style>
