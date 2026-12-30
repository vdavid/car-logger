<script lang="ts" module>
	import type { ChartPoint } from '../logic/chart';

	export interface Line {
		points: ChartPoint[];
		color: string;
		width?: number;
		opacity?: number;
	}
	export interface Dot {
		at: number;
		value: number;
		color: string;
		/** A ring is about something less sure. */
		ring?: boolean;
	}
</script>

<script lang="ts">
	import { number } from '../logic/format';
	import { nearestAt, pathOf, timeTicks, valueTicks } from '../logic/chart';

	interface Props {
		/** For screen readers. */
		label: string;
		/** What's picked, in words. */
		said: string;
		/** Drawn in this order. */
		lines: Line[];
		dots?: Dot[];
		/** Tinted, like the drives. */
		bands?: { from: number; to: number }[];
		from: number;
		to: number;
		/** Where the finger can stop. */
		stops: number[];
		at: number;
		onpick: (at: number) => void;
		/** The smallest range of values, so noise doesn't fill the chart. */
		least?: number;
		/** A line that means something, like zero. */
		base?: number;
		height?: number;
	}
	let {
		label,
		said,
		lines,
		dots = [],
		bands = [],
		from,
		to,
		stops,
		at,
		onpick,
		least = 0,
		base,
		height = 190
	}: Props = $props();
	const top = 10;
	const left = 44;
	const right = 12;
	const bottom = $derived(height - 26);
	let width = $state(400);

	const values = $derived([
		...lines.flatMap(({ points }) =>
			points.flatMap(({ value }) => (value === undefined ? [] : [value]))
		),
		...dots.map(({ value }) => value),
		...(base === undefined ? [] : [base])
	]);
	const range = $derived.by(() => {
		const [min, max] = [Math.min(...values), Math.max(...values)];
		const room = Math.max((max - min) * 1.16, least);
		const middle = (min + max) / 2;
		return { min: middle - room / 2, max: middle + room / 2 };
	});
	const x = $derived(
		(time: number) => left + ((time - from) / (to - from || 1)) * (width - left - right)
	);
	const y = $derived(
		(value: number) =>
			bottom - ((value - range.min) / (range.max - range.min || 1)) * (bottom - top)
	);
	const scale = $derived(valueTicks(range.min, range.max));
	const times = $derived(timeTicks(from, to, Math.max(2, Math.floor((width - left) / 72))));
</script>

<div class="plot" bind:clientWidth={width}>
	<svg {width} {height} aria-hidden="true">
		{#each bands as band, i (i)}
			<rect
				class="band"
				x={x(band.from)}
				width={Math.max(1.5, x(band.to) - x(band.from))}
				y={top}
				height={bottom - top}
			/>
		{/each}
		{#each scale.ticks as tick (tick)}
			<line class="grid" x1={left} x2={width} y1={y(tick)} y2={y(tick)} />
			<text class="value" x={left - 8} y={y(tick) + 5}>{number(tick, scale.decimals)}</text>
		{/each}
		{#if base !== undefined}
			<line class="base" x1={left} x2={width} y1={y(base)} y2={y(base)} />
		{/if}
		{#each times as { at: time, text } (time)}
			{#if x(time) > left + 12 && x(time) < width - 20}<text
					class="time"
					x={x(time)}
					y={height - 5}
				>
					{text}
				</text>{/if}
		{/each}
		{#each lines as line, i (i)}
			<path
				d={pathOf(line.points, x, y)}
				stroke={line.color}
				stroke-width={line.width ?? 2.2}
				opacity={line.opacity}
			/>
		{/each}
		<line class="cursor" x1={x(at)} x2={x(at)} y1={top} y2={bottom} />
		{#each dots as { at: time, value, color, ring }, i (i)}
			<circle
				class={{ now: time === at }}
				cx={x(time)}
				cy={y(value)}
				r={ring ? 4 : 5}
				fill={ring ? 'var(--page)' : color}
				stroke={ring ? color : 'var(--page)'}
			/>
		{/each}
	</svg>
	{#if stops.length > 1}
		<input
			type="range"
			min={from}
			max={to}
			step="any"
			value={at}
			oninput={(event) => {
				const next = nearestAt(stops, event.currentTarget.valueAsNumber);
				event.currentTarget.value = String(next);
				onpick(next);
			}}
			onkeydown={(event) => {
				const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
				if (!by) return;
				event.preventDefault();
				const next = stops[stops.indexOf(at) + by];
				if (next !== undefined) onpick(next);
			}}
			style:left="{left}px"
			style:right="{right}px"
			aria-label={label}
			aria-valuetext={said}
		/>
	{/if}
</div>

<style>
	.plot {
		position: relative;
	}
	svg {
		display: block;
		overflow: hidden;
	}
	text {
		fill: var(--quiet);
		font-size: 13px;
	}
	.value {
		text-anchor: end;
	}
	.time {
		text-anchor: middle;
	}
	path {
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.band {
		fill: var(--use);
		opacity: 0.16;
	}
	.grid {
		stroke: var(--ink);
		stroke-opacity: 0.09;
	}
	.base {
		stroke: var(--ink);
		stroke-opacity: 0.28;
	}
	.cursor {
		stroke: var(--ink);
		stroke-opacity: 0.35;
	}
	circle {
		stroke-width: 2;
	}
	.now {
		stroke: var(--ink);
	}
	/* Catches the finger. Moving up or down still scrolls the page. */
	input {
		position: absolute;
		top: 0;
		bottom: 0;
		width: auto;
		height: 100%;
		margin: 0;
		appearance: none;
		background: none;
		opacity: 0;
		touch-action: pan-y;
	}
	input::-webkit-slider-thumb {
		width: 1px;
		height: 100%;
		appearance: none;
	}
	.plot:has(input:focus-visible) {
		outline: 2px solid var(--use);
		outline-offset: 4px;
	}
</style>
