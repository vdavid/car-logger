<script lang="ts">
	import type { Past } from '../history/past';
	import type { Live } from '../live.svelte';
	import { ago } from '../logic/format';
	import { missing, otherResults, summary, type Finding, type FindingId } from '../logic/health';
	import Heading from '../ui/Heading.svelte';
	import Row from '../ui/Row.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import Card from './Card.svelte';
	import '../history/history.css';

	interface Props {
		live: Live;
		/** The card that's open from the start. Without one, it's those that need a look. */
		first?: FindingId;
		onpast: (page: Past) => void;
		onclose: () => void;
	}
	let { live, first, onpast, onclose }: Props = $props();

	const found = $derived(live.findings);
	const others = $derived(live.health ? otherResults(live.health) : []);
	const drives = $derived(live.health?.drives.length ?? 0);
	/** What David opened or closed himself. */
	let chosen = $state<Partial<Record<FindingId, boolean>>>({});
	const isOpen = ({ id, state }: Finding) =>
		chosen[id] ?? (first ? id === first : state === 'bad' || state === 'watch');
	const count = $derived(summary(found));
	const copied = $derived(live.health?.fetchedAt);
</script>

<Sheet title="Health" back {onclose}>
	<div class="history">
		<h1>{count.text}</h1>
		<p class="words">
			{#if !live.health}
				Getting what the drives say…
			{:else if copied === undefined}
				{live.health.problem ?? 'The NAS hasn’t answered yet.'} So this has only what the phone knows
				itself.
			{:else}
				{live.health.problem ?? ''}
				From {drives === 1 ? 'one drive' : `${drives} drives`}. The phone’s copy is {copied >
				live.now - 60_000
					? 'fresh'
					: `from ${ago(live.now - copied)}`}.
			{/if}
		</p>
		<div class="cards">
			{#each found as finding (finding.id)}
				<Card
					{finding}
					drives={finding.id === 'coolant' ? live.health?.drives : undefined}
					now={live.now}
					open={isOpen(finding)}
					scrolls={finding.id === first}
					ontoggle={() => (chosen[finding.id] = !isOpen(finding))}
					{onpast}
				/>
			{/each}
		</div>
		<div class="columns">
			<section>
				<Heading text="Not known yet" />
				<dl>
					{#each missing(found) as [name, why] (name)}
						<Row label={name} value="" note={why} />
					{/each}
				</dl>
			</section>
			{#if others.length}
				<section>
					<Heading text="Other self-tests" />
					<dl>
						{#each others as { label, value } (label)}
							<Row {label} value="" note={value} />
						{/each}
					</dl>
				</section>
			{/if}
		</div>
	</div>
</Sheet>

<style>
	h1 {
		font-size: 34px !important;
	}
	.words {
		padding-top: 6px;
	}
	@media (orientation: landscape) {
		.cards {
			columns: 2;
			column-gap: 40px;
		}
	}
</style>
