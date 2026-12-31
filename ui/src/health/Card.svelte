<script lang="ts">
	import type { Past } from '../history/past';
	import { ago } from '../logic/format';
	import type { Finding, HealthDrive } from '../logic/health';
	import Icon from '../ui/Icon.svelte';
	import Trend from './Trend.svelte';
	import WarmUp from './WarmUp.svelte';

	interface Props {
		finding: Finding;
		/** Only for the one about the coolant, which draws how each drive warmed up. */
		drives?: HealthDrive[];
		now: number;
		open: boolean;
		scrolls: boolean;
		ontoggle: () => void;
		onpast: (page: Past) => void;
	}
	let { finding, drives, now, open, scrolls, ontoggle, onpast }: Props = $props();
	const { range, rows, trend, more } = $derived(finding);
	const isDrawn = $derived((trend?.points.length ?? 0) > 1);
	const id = $derived(`health-${finding.id}`);

	const toView = (node: HTMLElement) => {
		if (scrolls) node.scrollIntoView({ block: 'start' });
	};
</script>

<section {@attach toView}>
	<button aria-expanded={open} aria-controls={id} onclick={ontoggle}>
		<Icon name={finding.icon} />
		<b>{finding.name}</b>
		<span class="value">{finding.value}</span>
		<span class={['verdict', finding.state]}><i></i>{finding.verdict}</span>
		<span class={['arrow', { open }]}><Icon name="chevron-down" /></span>
	</button>
	{#if open}
		<div {id}>
			<p>{finding.means}</p>
			{#if isDrawn && trend}<Trend {trend} {now} name={finding.name} />{/if}
			{#if drives}<WarmUp {drives} />{/if}
			<dl>
				{#if range}
					<dt>Normal</dt>
					<dd>{range.text} <small>Source: {range.source}</small></dd>
				{/if}
				<dt>Next</dt>
				<dd>{finding.next}</dd>
				{#each rows ?? [] as { label, value } (label)}
					<dt>{label}</dt>
					<dd>{value}</dd>
				{/each}
			</dl>
			<p class="basis">
				{finding.basis}.{finding.at === undefined
					? ''
					: ` The latest is from ${ago(Math.max(0, now - finding.at))}.`}
			</p>
			{#if more}
				<button class="more" onclick={() => onpast(more.page)}>
					{more.label}<Icon name="chevron-right" />
				</button>
			{/if}
		</div>
	{/if}
</section>

<style>
	section {
		border-top: 1px solid var(--line);
		break-inside: avoid;
		scroll-margin-top: 64px;
	}
	button {
		display: grid;
		grid-template-columns: 24px minmax(0, 1fr) auto 24px;
		align-items: center;
		gap: 2px 12px;
		width: 100%;
		min-height: 72px;
		padding: 12px 0;
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	button > :global(.icon) {
		color: var(--quiet);
	}
	b {
		font-weight: 500;
	}
	.value {
		font-size: 19px;
		font-weight: 500;
		text-align: right;
	}
	.verdict {
		grid-area: 2 / 2 / auto / 4;
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--quiet);
		font-size: 15px;
	}
	/* The words say it too, so nobody has to tell the colors apart. */
	i {
		width: 10px;
		height: 10px;
		border: 2px solid var(--quiet);
		border-radius: 50%;
	}
	.fine i {
		border-color: var(--charge);
		background: var(--charge);
	}
	.watch i {
		border-color: var(--soon);
		background: var(--soon);
	}
	.bad i {
		border-color: var(--warn);
		background: var(--warn);
	}
	.bad {
		color: var(--warn);
	}
	.arrow {
		grid-area: 1 / 4 / span 2 / auto;
		color: var(--quiet);
	}
	.arrow.open {
		rotate: 180deg;
	}
	div {
		padding: 0 0 20px 36px;
	}
	dl {
		display: grid;
		gap: 2px;
		padding-top: 6px;
	}
	dt {
		padding-top: 8px;
		color: var(--quiet);
		font-size: 15px;
	}
	small {
		display: block;
		color: var(--quiet);
		font-size: 15px;
	}
	.basis {
		padding-top: 14px;
		color: var(--quiet);
		font-size: 15px;
	}
	.more {
		display: flex;
		justify-content: space-between;
		min-height: 52px;
		margin-top: 10px;
		padding: 0;
		border-top: 1px solid var(--line);
	}
</style>
