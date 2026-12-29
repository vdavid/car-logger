<script lang="ts">
	import { untrack } from 'svelte';
	import type { Live } from '../live.svelte';
	import { guideById, guideFor } from '../guides';
	import { copyAge, itemName } from '../logic/crm';
	import { stopsOf, type Picture } from '../logic/guide';
	import { begun, current, nextOpen, resumeAt, toggled, type Progress } from '../logic/progress';
	import Heading from '../ui/Heading.svelte';
	import NoteText from '../ui/NoteText.svelte';
	import Sheet from '../ui/Sheet.svelte';
	import Overview from './Overview.svelte';
	import Steps from './Steps.svelte';
	import Task from './Task.svelte';

	interface Props {
		live: Live;
		/** The maintenance item's id. */
		id: string;
		host?: (slot: HTMLElement) => () => void;
		/** What the 3D car shows, while a step is open. */
		picture: Picture | undefined;
		onclose: () => void;
	}
	let { live, id, host, picture = $bindable(), onclose }: Props = $props();

	/** One guide can lead to another, and Back leads out again. */
	interface Place {
		/** What the ticks are kept by: the item's id, or `guide/…` for a guide without an item in the CRM. */
		id: string;
		guide?: string;
		view: 'task' | 'steps' | 'list';
		at: number;
	}
	const itemOf = (id: string) => live.records?.maintenance.find((it) => it.id === id);
	const placeOf = (id: string, guide?: string): Place => {
		const item = itemOf(id);
		if (import.meta.env.DEV && !item) guide ??= guideFor(id)?.id ?? id;
		return { id, guide: guide ?? (item && guideFor(item.name)?.id), view: 'task', at: 0 };
	};
	let places = $state.raw<Place[]>(untrack(() => [placeOf(id)]));
	const place = $derived(places[places.length - 1]);
	const change = (more: Partial<Place>) =>
		(places = [...places.slice(0, -1), { ...place, ...more }]);
	let asking = $state(false);

	const item = $derived(itemOf(place.id));
	const guide = $derived(place.guide ? guideById(place.guide) : undefined);
	const stops = $derived(guide ? stopsOf(guide) : []);
	const progress = $derived(guide && current(live.progress[place.id], guide.id, item?.last?.on));
	const done = $derived(progress?.done ?? []);
	const name = $derived(guide?.title ?? (item ? itemName(item) : 'Maintenance'));

	$effect(() => {
		// After the last step, the car stands there whole.
		picture =
			place.view === 'task'
				? undefined
				: (stops[place.at]?.picture ?? {
						view: { camera: 'front-left' },
						turn: { x: false, z: false }
					});
	});
	$effect(() => () => (picture = undefined));

	function keep(more: Partial<Progress>) {
		if (!guide) return;
		live.keep(place.id, { ...(progress ?? begun(guide.id, item?.last?.on, live.now)), ...more });
	}
	function go(at: number) {
		change({ at, view: 'steps' });
		// The page after the last step isn't a place to come back to.
		if (stops[at]) keep({ at: stops[at].key });
	}
	const tick = (key: string) => keep({ done: toggled(done, key) });
	function finish() {
		const now = toggled(done, stops[place.at].key, true);
		const next = nextOpen(stops, now, place.at);
		// What was left out before stays left out: the end says so.
		const at = next !== undefined && next > place.at ? next : stops.length;
		keep({ done: now, at: stops[at]?.key });
		change({ at });
	}
	function lead(to: string) {
		const own = live.records?.maintenance.find((it) => guideFor(it.name)?.id === to);
		places = [...places, placeOf(own?.id ?? `guide/${to}`, to)];
	}

	/** One step back: Android's, and the arrows at the top. */
	export function back() {
		if (asking) asking = false;
		else if (place.view === 'list') change({ view: 'steps' });
		else if (place.view === 'steps') change({ view: 'task' });
		else if (places.length > 1) places = places.slice(0, -1);
		else onclose();
	}
	if (import.meta.env.DEV) {
		// For stills: `&step=plug-out`, `&step=end`, and `&view=list` with it.
		const query = new URLSearchParams(location.search);
		const wanted = query.get('step');
		untrack(() => {
			const at = stops.findIndex(({ key }) => key === wanted);
			if (wanted)
				change({
					at: at < 0 ? stops.length : at,
					view: query.has('list') ? 'list' : 'steps'
				});
		});
	}
</script>

{#key places.length}
	<Task
		{name}
		{item}
		{guide}
		car={live.records}
		now={live.now}
		age={copyAge(live.crm, live.now)}
		{progress}
		onstart={() => go(resumeAt(stops, progress))}
		onopen={go}
		ontick={tick}
		onpack={(key) => keep({ packed: toggled(progress?.packed ?? [], key) })}
		onstartover={() => (asking = true)}
		onclose={back}
	/>
	{#if place.view !== 'task'}
		<Steps
			{name}
			{stops}
			{done}
			at={place.at}
			{host}
			ongo={go}
			ondone={finish}
			onundo={() => tick(stops[place.at].key)}
			onguide={lead}
			onlist={() => change({ view: 'list' })}
			onclose={() => change({ view: 'task' })}
		/>
	{/if}
	{#if place.view === 'list'}
		<Sheet title="All steps" back onclose={() => change({ view: 'steps' })}>
			<Overview {stops} {done} at={place.at} onopen={go} ontick={tick} />
			{#if item?.howTo}
				<Heading text="Your notes" icon="notes" />
				<NoteText text={item.howTo} />
			{/if}
		</Sheet>
	{/if}
{/key}
{#if asking}
	<dialog class="ask" {@attach (dialog) => dialog.showModal()} onclose={() => (asking = false)}>
		<h2>Start over?</h2>
		<p>This clears all the ticks: the steps, the parts, and the tools.</p>
		<form method="dialog">
			<button class="quiet">Keep them</button>
			<button onclick={() => live.keep(place.id, undefined)}>Start over</button>
		</form>
	</dialog>
{/if}

<style>
	.ask {
		width: min(420px, 100% - 40px);
		padding: 24px;
		border: 0;
		border-radius: 20px;
		background: var(--raised);
		color: var(--ink);
	}
	.ask::backdrop {
		background: rgb(0 0 0 / 0.65);
	}
	h2 {
		font-size: 26px;
		font-weight: 600;
	}
	.ask p {
		padding: 8px 0 22px;
		color: var(--quiet);
		font-size: 18px;
	}
	form {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	form button {
		min-height: 68px;
		padding: 0 10px;
		border-radius: 14px;
	}
	.quiet {
		background: var(--line);
		color: var(--ink);
	}
</style>
