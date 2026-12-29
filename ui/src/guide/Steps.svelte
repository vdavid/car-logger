<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import { guideById } from '../guides';
	import { cautionsOf, type Stop } from '../logic/guide';
	import { showDialog } from '../ui/dialog';
	import Icon from '../ui/Icon.svelte';
	import Warnings from '../ui/Warnings.svelte';

	interface Props {
		name: string;
		stops: Stop[];
		done: string[];
		/** `stops.length` is the page after the last step. */
		at: number;
		host?: (slot: HTMLElement) => () => void;
		ongo: (index: number) => void;
		/** Ticks the step, and goes on to the next open one. */
		ondone: () => void;
		onundo: () => void;
		/** Another guide that a step leads to. */
		onguide: (id: string) => void;
		onlist: () => void;
		onclose: () => void;
	}
	let { name, stops, done, at, host, ongo, ondone, onundo, onguide, onlist, onclose }: Props =
		$props();
	const stop = $derived<Stop | undefined>(stops[at]);
	const step = $derived(stop?.step);
	const cautions = $derived(stop ? cautionsOf(stop) : []);
	const ticked = $derived(!!stop && done.includes(stop.key));
	const open = $derived(stops.flatMap(({ key }, index) => (done.includes(key) ? [] : index)));
	const next = $derived(step?.guide ? guideById(step.guide) : undefined);

	/** Which way the last step went, so the next one comes from there. */
	let way = $state(1);
	function go(index: number) {
		if (index < 0 || index > stops.length) return;
		way = index < at ? -1 : 1;
		ongo(index);
	}
	const motion = $derived({ x: way * 46, duration: prefersReducedMotion.current ? 0 : 200 });

	/** A finger that bounces mustn't tick the next step too. */
	let tappedAt = -Infinity;
	function once(action: () => void) {
		if (performance.now() - tappedAt < 500) return;
		tappedAt = performance.now();
		action();
	}

	/** A swipe across the words. On the picture, a finger turns the car. */
	let finger: { id: number; x: number; y: number } | undefined;
	function up(event: PointerEvent) {
		if (finger?.id !== event.pointerId) return;
		const [dx, dy] = [event.clientX - finger.x, event.clientY - finger.y];
		finger = undefined;
		if (Math.abs(dx) > 56 && Math.abs(dx) > 1.6 * Math.abs(dy)) go(at + (dx < 0 ? 1 : -1));
	}
</script>

<dialog aria-label={name} {@attach showDialog} {onclose}>
	<header>
		<form method="dialog">
			<button class="plain" aria-label="Back"><Icon name="chevron-left" size={28} /></button>
		</form>
		<div class="where">
			<b>{stop?.section ?? name}</b>
			<span>{stop ? `Step ${at + 1} of ${stops.length}` : 'The end'}</span>
		</div>
		<button class="plain" aria-label="All steps" onclick={onlist}>
			<Icon name="list-check" size={28} />
		</button>
		<div class="bar" aria-hidden="true">
			{#each stops as { key }, index (key)}
				<i class={{ on: done.includes(key), here: index === at }}></i>
			{/each}
		</div>
	</header>

	<div class="stage" {@attach host}></div>

	<!-- svelte-ignore a11y_no_static_element_interactions (the arrows below do the same) -->
	<div
		class="words"
		onpointerdown={(event) =>
			(finger ??= { id: event.pointerId, x: event.clientX, y: event.clientY })}
		onpointerup={up}
		onpointercancel={() => (finger = undefined)}
	>
		{#key at}
			<div class="page" in:fly={motion}>
				{#if step}
					{#if cautions.length}<Warnings warnings={cautions} />{/if}
					{#if stop?.turn}<p class="turn">{stop?.turn}</p>{/if}
					<h2>{step.do}</h2>
					{#if step.torque}
						<div class="fact torque">
							<Icon name="tool" size={28} />
							<p><b>{String(step.torque.nm)} Nm</b>{step.torque.what}</p>
						</div>
					{/if}
					{#if step.expect}
						<div class="fact">
							<Icon name="check" size={26} />
							<p>{step.expect.good}</p>
							{#if step.expect.otherwise}
								<Icon name="x" size={26} />
								<p class="otherwise">{step.expect.otherwise}</p>
							{/if}
						</div>
					{/if}
					{#if step.detail}<p class="detail">{step.detail}</p>{/if}
					{#if next}
						<button class="guide" onclick={() => onguide(next.id)}>
							<span>{next.title}</span>
							<Icon name="chevron-right" />
						</button>
					{/if}
				{:else if open.length}
					<h2>
						{open.length === 1 ? 'One step is still open.' : `${open.length} steps are still open.`}
					</h2>
					<button class="guide" onclick={() => go(open[0])}>
						<span>{stops[open[0]].step.do}</span>
						<Icon name="chevron-right" />
					</button>
				{:else}
					<h2>That’s all of it.</h2>
					<p class="detail">Log it in the CRM. Once the app hears of it, the ticks start over.</p>
				{/if}
			</div>
		{/key}
	</div>

	<footer>
		<button class="arrow" aria-label="Previous step" disabled={at === 0} onclick={() => go(at - 1)}>
			<Icon name="chevron-left" size={34} />
		</button>
		{#if !stop}
			<button class="done" onclick={onclose}>Close</button>
		{:else if ticked}
			<button class="done ticked" onclick={() => once(onundo)}>
				<Icon name="check" size={30} />Done<small>Tap to undo</small>
			</button>
		{:else}
			<button class="done" onclick={() => once(ondone)}><Icon name="check" size={30} />Done</button>
		{/if}
		<button class="arrow" aria-label="Next step" disabled={!stop} onclick={() => go(at + 1)}>
			<Icon name="chevron-right" size={34} />
		</button>
	</footer>
</dialog>

<style>
	dialog {
		display: grid;
		grid-template: 'top' auto 'stage' 37% 'words' minmax(0, 1fr) 'done' auto / minmax(0, 1fr);
		width: 100%;
		max-width: 100%;
		height: 100%;
		max-height: 100%;
		margin: 0;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
		border: 0;
		background: var(--page);
		color: var(--ink);
		overflow: hidden;
	}
	header {
		display: grid;
		grid-area: top;
		grid-template-columns: 64px minmax(0, 1fr) 64px;
		align-items: center;
	}
	.plain {
		display: grid;
		place-items: center;
		width: 64px;
		height: 64px;
		padding: 0;
		background: none;
		color: var(--ink);
	}
	.where {
		text-align: center;
	}
	.where b {
		display: block;
		overflow: hidden;
		font-size: 18px;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.where span {
		color: var(--quiet);
		font-size: 15px;
	}
	.bar {
		display: flex;
		grid-column: 1 / -1;
		gap: 3px;
		padding: 0 20px;
	}
	.bar i {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		background: var(--line);
	}
	.bar .on {
		background: color-mix(in srgb, var(--charge) 65%, var(--page));
	}
	.bar .here {
		background: var(--ink);
	}
	.stage {
		grid-area: stage;
		min-height: 0;
	}
	.words {
		grid-area: words;
		padding: 0 20px;
		overflow: hidden auto;
		touch-action: pan-y;
		mask-image: linear-gradient(#000 calc(100% - 28px), transparent);
	}
	.page {
		display: grid;
		gap: 14px;
		padding: 6px 0 32px;
	}
	.turn {
		margin-bottom: -10px;
		color: var(--point);
		font-size: 19px;
		font-weight: 600;
	}
	h2 {
		font-size: 27px;
		font-weight: 600;
		line-height: 1.25;
	}
	.detail {
		color: var(--quiet);
		font-size: 19px;
	}
	.fact {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr);
		align-items: center;
		gap: 12px 14px;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--raised);
		font-size: 19px;
	}
	.fact :global(.icon) {
		color: var(--charge);
	}
	.fact :global(.icon:nth-of-type(2)) {
		color: var(--warn);
	}
	.torque :global(.icon) {
		color: var(--quiet);
	}
	.torque b {
		display: block;
		color: var(--ink);
		font-size: 46px;
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.01em;
	}
	.torque p,
	.otherwise {
		color: var(--quiet);
	}
	.guide {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 64px;
		padding: 10px 16px;
		border-radius: 14px;
		background: var(--line);
		color: var(--ink);
		font-size: 18px;
		font-weight: 500;
		text-align: left;
	}
	footer {
		display: grid;
		grid-area: done;
		grid-template-columns: 76px minmax(0, 1fr) 76px;
		gap: 10px;
		padding: 10px 16px 16px;
	}
	.arrow,
	.done {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 88px;
		padding: 0;
		border-radius: 18px;
	}
	.arrow {
		background: var(--raised);
		color: var(--ink);
	}
	.arrow:disabled {
		opacity: 0.35;
	}
	.done {
		flex-wrap: wrap;
		align-content: center;
		gap: 0 10px;
		font-size: 28px;
	}
	.ticked {
		background: var(--raised);
		color: var(--charge);
	}
	small {
		flex-basis: 100%;
		color: var(--quiet);
		font-size: 14px;
		font-weight: 400;
	}

	@media (orientation: landscape) {
		dialog {
			grid-template:
				'stage top' auto 'stage words' minmax(0, 1fr) 'stage done' auto
				/ minmax(0, 0.85fr) minmax(0, 1fr);
		}
		.plain {
			height: 56px;
		}
		h2 {
			font-size: 24px;
		}
		.arrow,
		.done {
			min-height: 72px;
		}
		footer {
			padding: 6px 16px 12px;
		}
	}
</style>
