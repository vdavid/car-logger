<script lang="ts">
	import type { Guide } from '../guides/types';
	import {
		byDanger,
		levelText,
		listsOf,
		minutesText,
		sourcesOf,
		stopsOf,
		thingKey
	} from '../logic/guide';
	import { itemText, kmText, money, type CrmCar, type Item } from '../logic/crm';
	import { doneCount, type Progress } from '../logic/progress';
	import Heading from '../ui/Heading.svelte';
	import Icon from '../ui/Icon.svelte';
	import More from '../ui/More.svelte';
	import NoteText from '../ui/NoteText.svelte';
	import Row from '../ui/Row.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import Tick from '../ui/Tick.svelte';
	import Warnings from '../ui/Warnings.svelte';
	import Overview from './Overview.svelte';

	interface Props {
		name: string;
		/** Missing for a guide that another one led to, when the CRM has no such task. */
		item?: Item;
		guide?: Guide;
		car?: CrmCar;
		now: number;
		age?: string;
		progress?: Progress;
		onstart: () => void;
		onopen: (index: number) => void;
		ontick: (key: string) => void;
		onpack: (key: string) => void;
		onstartover: () => void;
		onclose: () => void;
	}
	let {
		name,
		item,
		guide,
		car,
		now,
		age,
		progress,
		onstart,
		onopen,
		ontick,
		onpack,
		onstartover,
		onclose
	}: Props = $props();

	const stops = $derived(guide ? stopsOf(guide) : []);
	const lists = $derived(guide ? listsOf(guide) : []);
	const sources = $derived(guide ? sourcesOf(guide) : []);
	const count = $derived(doneCount(stops, progress));
	const ticked = $derived(count + (progress?.packed.length ?? 0));
	let all = $state(false);
	const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
</script>

<Sheet title={name} back {onclose}>
	<div class={['columns', { alone: !guide }]}>
		<div class="first">
			{#if age}<p class="age">{age}</p>{/if}
			{#if guide}<p class="what">{guide.what}</p>{/if}
			<dl>
				{#if item && car}
					<Row
						label="Due"
						icon="calendar-due"
						value={itemText(item, car, now)}
						warn={item.tone === 'bad'}
						note={guide?.every?.text}
					/>
					{#if item.last}
						<Row label="Last done" icon="history" value={item.last.on} note={kmText(item.last)} />
					{/if}
				{:else if guide?.every}
					<Row label="How often" icon="calendar-due" value="" note={guide.every.text} />
				{/if}
				{#if guide?.minutes}
					<Row label="Time" icon="clock" value={minutesText(guide.minutes)} />
				{/if}
				{#if guide?.level}
					<Row label="Difficulty" icon="stairs-up" value={levelText[guide.level]} />
				{/if}
				{#if item?.costEstimate !== undefined}
					<Row
						label="Cost"
						icon="receipt-tax"
						value={item.costEstimate === 0
							? 'Free'
							: `About ${money(Math.round(item.costEstimate), item.currency)}`}
					/>
				{/if}
				{#if item?.whereDone}<Row
						label="Where"
						icon="map-pin"
						value={capital(item.whereDone)}
					/>{/if}
			</dl>
			{#if stops.length}
				<div class="start">
					<button class="big" onclick={onstart}>
						<Icon name="player-play" size={26} />
						{count === stops.length ? 'Look again' : progress ? 'Continue' : 'Start'}
					</button>
					<p>
						{#if count === stops.length}
							All {stops.length} steps are done. Once the CRM knows, the ticks start over.
						{:else if count}
							{count} of {stops.length} steps are done
						{:else}
							{stops.length} steps, one at a time
						{/if}
					</p>
				</div>
			{/if}
			{#if guide?.warnings.length}
				<Heading text="Watch out" icon="alert-triangle" />
				<Warnings warnings={byDanger(guide.warnings)} />
			{/if}
		</div>

		<div>
			{#each lists as { id, title, icon, things } (id)}
				<Heading text={title} {icon} />
				{#each things as thing (thing.name)}
					<Tick
						text={thing.name}
						note={[thing.spec, thing.optional && 'optional'].filter(Boolean).join(', ')}
						on={!!progress?.packed.includes(thingKey(id, thing))}
						ontick={() => onpack(thingKey(id, thing))}
					/>
				{/each}
			{/each}
			{#if guide?.lookUp?.length}
				<Heading text="Not in any manual we found" icon="help-circle" />
				{#each guide.lookUp as text (text)}
					<p class="look">{text}</p>
				{/each}
			{/if}
			{#if stops.length}
				<div class="steps">
					<More
						label="All steps"
						note={String(stops.length)}
						open={all}
						onclick={() => (all = !all)}
					/>
					{#if all}<Overview {stops} done={progress?.done ?? []} {onopen} {ontick} />{/if}
				</div>
			{/if}
			{#if ticked}
				<button class="over" onclick={onstartover}><Icon name="arrow-back-up" />Start over</button>
			{/if}
			{#if item?.howTo}
				<Heading text="Your notes" icon="notes" />
				<NoteText text={item.howTo} />
			{/if}
			{#if !guide && !item?.howTo}
				<p class="none">There’s no guide for this one, and no notes in the CRM.</p>
			{/if}
			{#if sources.length}
				<div class="sources">
					<Heading text="Sources" icon="book-2" />
					<ul>
						{#each sources as { id, title, url, pages } (id)}
							<li>
								{#if url}
									<button onclick={() => window.CarNative?.openLink(url)}>{title}</button>
								{:else}{title}{/if}
								{#if pages.length}
									<span>{pages.length > 1 ? 'Pages' : 'Page'} {pages.join(', ')}</span>
								{/if}
							</li>
						{/each}
					</ul>
					<p>
						These are notes by people who aren’t mechanics. Where they differ from your car’s
						manual, the manual counts.
					</p>
				</div>
			{/if}
		</div>
	</div>
</Sheet>

<style>
	.age {
		padding-bottom: 8px;
		color: var(--soon);
		font-size: 15px;
	}
	.what {
		padding: 4px 0 18px;
		font-size: 21px;
	}
	.start {
		padding: 20px 0 4px;
		border-top: 1px solid var(--line);
	}
	.start p {
		padding-top: 10px;
		color: var(--quiet);
		font-size: 15px;
		text-align: center;
	}
	.big {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		width: 100%;
		min-height: 76px;
		border-radius: 16px;
		font-size: 24px;
	}
	.look {
		padding-bottom: 12px;
	}
	.steps {
		margin-top: 26px;
	}
	.over {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 16px;
		min-height: 60px;
		background: var(--line);
		color: var(--ink);
	}
	.none {
		padding-top: 20px;
		color: var(--quiet);
	}
	.sources {
		color: var(--quiet);
		font-size: 14px;
	}
	ul {
		display: grid;
		gap: 10px;
		padding: 0 0 18px;
		list-style: none;
	}
	li span {
		display: block;
		opacity: 0.8;
	}
	li button {
		min-height: 0;
		margin: -8px 0;
		padding: 8px 0;
		border-radius: 0;
		background: none;
		color: var(--use);
		font-weight: 400;
		text-align: left;
	}

	@media (orientation: landscape) {
		.columns:not(.alone) {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
		/* Start stays in sight. */
		.columns:not(.alone) .first {
			display: flex;
			flex-direction: column;
		}
		.age,
		.what,
		.start {
			order: -1;
		}
		.start {
			padding: 0 0 18px;
			border: 0;
		}
	}
</style>
