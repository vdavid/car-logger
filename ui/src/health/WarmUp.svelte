<script lang="ts">
	import { pathOf, type ChartPoint } from '../logic/chart';
	import { thermostatC, type HealthDrive } from '../logic/health';

	let { drives }: { drives: HealthDrive[] } = $props();
	let width = $state(300);
	const height = 150;
	const left = 34;
	const bottom = height - 22;

	/** The newest ones that lasted a while, the latest on top. A hole of over three minutes stays one. */
	const curves = $derived(
		drives
			.filter((it) => (it.coolant?.points.at(-1)?.[0] ?? 0) >= 300 && it.coolant!.points.length > 4)
			.slice(-6)
			.map(({ id, coolant }) => ({
				id,
				points: coolant!.points.flatMap(([at, value], i, all): ChartPoint[] =>
					i && at - all[i - 1][0] > 180 ? [{ at: at - 1 }, { at, value }] : [{ at, value }]
				)
			}))
	);
	const values = $derived(
		curves.flatMap(({ points }) =>
			points.flatMap(({ value }) => (value === undefined ? [] : [value]))
		)
	);
	const low = $derived(Math.min(20, ...values));
	const high = $derived(Math.max(95, ...values));
	const long = $derived(Math.max(900, ...curves.map(({ points }) => points.at(-1)!.at)));
	const x = $derived((at: number) => left + (at / long) * (width - left - 8));
	const y = $derived((value: number) => bottom - ((value - low) / (high - low)) * (bottom - 6));
	const step = $derived([300, 600, 900, 1800, 3600].find((it) => long / it <= 5) ?? 7200);
	const times = $derived(Array.from({ length: Math.floor(long / step) }, (_, i) => (i + 1) * step));
</script>

{#if curves.length}
	<div class="curves" bind:clientWidth={width}>
		<p>How the engine warmed up, minute by minute</p>
		<svg {width} {height} role="img" aria-label="The coolant’s temperature on the last drives">
			<line class="limit" x1={left} x2={width} y1={y(thermostatC)} y2={y(thermostatC)} />
			{#each [40, 60, 80] as c (c)}<text x={left - 8} y={y(c) + 5}>{c}°</text>{/each}
			{#each times as at (at)}
				<text class="time" x={x(at)} y={height - 4}>{at / 60} min</text>
			{/each}
			{#each curves as { id, points }, i (id)}
				<path class={{ last: i === curves.length - 1 }} d={pathOf(points, x, y)} />
			{/each}
		</svg>
		<p class="legend"><i></i>Latest drive<i class="others"></i>The ones before it</p>
	</div>
{/if}

<style>
	.curves {
		padding-top: 12px;
	}
	svg {
		display: block;
	}
	p {
		color: var(--quiet);
		font-size: 15px;
		padding-bottom: 6px;
	}
	text {
		fill: var(--quiet);
		font-size: 13px;
		text-anchor: end;
	}
	.time {
		text-anchor: middle;
	}
	.limit {
		stroke: var(--quiet);
		stroke-dasharray: 4 5;
		stroke-opacity: 0.7;
	}
	path {
		fill: none;
		stroke: var(--quiet);
		stroke-width: 1.6;
		stroke-linejoin: round;
		stroke-linecap: round;
		opacity: 0.5;
	}
	.last {
		stroke: var(--fuel);
		stroke-width: 2.4;
		opacity: 1;
	}
	i {
		background: var(--fuel);
	}
</style>
