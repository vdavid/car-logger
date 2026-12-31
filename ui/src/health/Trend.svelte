<script lang="ts">
	import { pathOf } from '../logic/chart';
	import { number } from '../logic/format';
	import type { Finding } from '../logic/health';
	import { dayName } from '../logic/trips';

	let { trend, now, name }: { trend: NonNullable<Finding['trend']>; now: number; name: string } =
		$props();
	let width = $state(300);
	const height = 92;
	const edge = 8;

	const points = $derived(
		trend.points.filter((it): it is { at: number; value: number } => it.value !== undefined)
	);
	const values = $derived(points.map(({ value }) => value));
	/** A limit far away from everything would press the line flat, so it's only in the picture if it's near. */
	const limits = $derived.by(() => {
		const [min, max] = [Math.min(...values), Math.max(...values)];
		const room = Math.max(max - min, Math.abs(max) * 0.15);
		return [trend.low, trend.high].filter(
			(it) => it !== undefined && it > min - 2 * room && it < max + 2 * room
		) as number[];
	});
	const range = $derived.by(() => {
		const [min, max] = [Math.min(...values, ...limits), Math.max(...values, ...limits)];
		const room = Math.max((max - min) * 0.12, Math.abs(max) * 0.02, 1e-3);
		return { min: min - room, max: max + room };
	});
	const from = $derived(points[0].at);
	const to = $derived(points.at(-1)!.at);
	const x = $derived((at: number) => edge + ((at - from) / (to - from || 1)) * (width - 2 * edge));
	const y = $derived(
		(value: number) => height - ((value - range.min) / (range.max - range.min)) * height
	);
	const text = $derived(
		(value: number) => `${number(value, trend.decimals)}${trend.unit && ` ${trend.unit}`}`
	);
	const isLimit = (value: number, which?: number) => value === which;
</script>

<div class="trend" bind:clientWidth={width}>
	<svg
		{width}
		{height}
		role="img"
		aria-label="{name}: from {text(values[0])} to {text(
			values.at(-1)!
		)}, over {points.length} readings"
	>
		{#each limits as limit (limit)}
			<line x1="0" x2={width} y1={y(limit)} y2={y(limit)} />
			<text
				x="0"
				y={isLimit(limit, trend.high) && y(limit) < height - 20 ? y(limit) + 15 : y(limit) - 5}
			>
				{isLimit(limit, trend.high) ? 'Up to' : 'From'}
				{text(limit)}
			</text>
		{/each}
		<path d={pathOf(points, x, y)} />
		{#if points.length <= 40}
			{#each points as { at, value } (at)}<circle cx={x(at)} cy={y(value)} r="3" />{/each}
		{/if}
		<circle class="last" cx={x(to)} cy={y(values.at(-1)!)} r="4.5" />
	</svg>
	<p>
		<span>{dayName(from, now)}: {text(values[0])}</span>
		<span>{dayName(to, now)}: {text(values.at(-1)!)}</span>
	</p>
</div>

<style>
	.trend {
		padding: 12px 0 4px;
	}
	svg {
		display: block;
		overflow: visible;
	}
	line {
		stroke: var(--quiet);
		stroke-dasharray: 4 5;
		stroke-opacity: 0.7;
	}
	text {
		fill: var(--quiet);
		font-size: 13px;
	}
	path {
		fill: none;
		stroke: var(--use);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	circle {
		fill: var(--use);
	}
	.last {
		stroke: var(--page);
		stroke-width: 2;
	}
	p {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding-top: 6px;
		color: var(--quiet);
		font-size: 13px;
	}
</style>
