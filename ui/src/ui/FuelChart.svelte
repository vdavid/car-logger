<script lang="ts">
	import { consumptionText } from '../logic/crm';
	import {
		nearest,
		scaleColor,
		seasonStops,
		smoothPath,
		yearStarts,
		type Point,
		type Scale
	} from '../logic/fuel';

	let { points, scale }: { points: Point[]; scale?: Scale } = $props();
	const id = $props.id();
	const height = 210;
	const top = 14;
	const bottom = height - 26;
	/** Room for the glow and the marker at both ends, and for the numbers on the left. */
	const left = 26;
	const right = 10;
	let width = $state(400);

	let picked = $state<number>();
	const first = $derived(points[0].at);
	const last = $derived(points[points.length - 1].at);
	const point = $derived(nearest(points, picked ?? last));

	const values = $derived(points.map(({ value }) => value));
	const min = $derived(Math.floor(Math.min(...values) * 2) / 2 - 0.25);
	const max = $derived(Math.ceil(Math.max(...values) * 2) / 2);
	const x = $derived(
		(at: number) => left + ((at - first) / (last - first)) * (width - left - right)
	);
	const y = $derived((value: number) => bottom - ((value - min) / (max - min)) * (bottom - top));

	const line = $derived(smoothPath(points.map(({ at, value }) => [x(at), y(value)])));
	const area = $derived(`${line}V${bottom}H${x(first)}Z`);
	const ticks = $derived(
		Array.from({ length: Math.floor(max) - Math.ceil(min) + 1 }, (_, i) => Math.ceil(min) + i)
	);
	const seasons = $derived(seasonStops(first, last));
	const seasonsFrom = $derived(seasons[0].at);
	const seasonsTo = $derived(seasons[seasons.length - 1].at);
	/** The same colors as the numbers, by height. */
	const heat = $derived(
		scale
			? [
					{ value: scale.high, color: 'var(--scale-high)' },
					{ value: scale.mid, color: 'var(--scale-mid)' },
					{ value: scale.low, color: 'var(--scale-low)' }
				]
			: [{ value: max, color: 'var(--ink)' }]
	);
</script>

<figure>
	<figcaption>
		<b style:color={scaleColor(point.value, scale)}>{consumptionText(point.value)}</b>
		<span>{point.from} – {point.on}</span>
	</figcaption>
	<div class="plot" bind:clientWidth={width}>
		<svg {width} {height} aria-hidden="true">
			<defs>
				<linearGradient
					id="{id}-seasons"
					gradientUnits="userSpaceOnUse"
					x1={x(seasonsFrom)}
					x2={x(seasonsTo)}
					y1="0"
					y2="0"
				>
					{#each seasons as { at, season, strength } (at)}
						<stop
							offset={(at - seasonsFrom) / (seasonsTo - seasonsFrom)}
							stop-color="var(--{season})"
							stop-opacity={strength}
						/>
					{/each}
				</linearGradient>
				<linearGradient
					id="{id}-heat"
					gradientUnits="userSpaceOnUse"
					x1="0"
					x2="0"
					y1={top}
					y2={bottom}
				>
					{#each heat as { value, color } (color)}
						<stop offset={(y(value) - top) / (bottom - top)} stop-color={color} />
					{/each}
				</linearGradient>
				<linearGradient id="{id}-rise" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stop-color="#fff" stop-opacity=".04" />
					<stop offset="1" stop-color="#fff" stop-opacity=".27" />
				</linearGradient>
				<linearGradient id="{id}-sink" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stop-color="#fff" stop-opacity=".34" />
					<stop offset="1" stop-color="#fff" stop-opacity="0" />
				</linearGradient>
				<mask id="{id}-low">
					<rect {width} height={bottom} fill="url(#{id}-rise)" />
				</mask>
				<mask id="{id}-high">
					<rect {width} height={bottom} fill="url(#{id}-sink)" />
				</mask>
				<filter id="{id}-glow" filterUnits="userSpaceOnUse" x="0" y="0" {width} {height}>
					<feGaussianBlur stdDeviation="6" />
				</filter>
			</defs>

			<rect
				x={left}
				width={Math.max(0, width - left)}
				height={bottom}
				fill="url(#{id}-seasons)"
				mask="url(#{id}-low)"
			/>
			{#each ticks as tick (tick)}
				<line class="grid" x1={left} x2={width} y1={y(tick)} y2={y(tick)} />
				<text x="0" y={y(tick) + 5}>{tick}</text>
			{/each}
			{#each yearStarts(first, last) as { year, at } (year)}
				<line class="grid" x1={x(at)} x2={x(at)} y1="0" y2={bottom + 6} />
				{#if x(at) < width - 40}<text x={x(at) + 4} y={height - 6}>{year}</text>{/if}
			{/each}

			<path d={area} fill="url(#{id}-heat)" mask="url(#{id}-high)" />
			<path class="line glow" d={line} stroke="url(#{id}-heat)" filter="url(#{id}-glow)" />
			<path class="line" d={line} stroke="url(#{id}-heat)" />

			<line class="cursor" x1={x(point.at)} x2={x(point.at)} y1="0" y2={bottom} />
			<circle
				cx={x(point.at)}
				cy={y(point.value)}
				r="5.5"
				fill={scaleColor(point.value, scale) ?? 'var(--ink)'}
			/>
		</svg>
		<input
			type="range"
			min={first}
			max={last}
			step="any"
			value={point.at}
			oninput={(event) => (picked = event.currentTarget.valueAsNumber)}
			style:left="{left}px"
			style:right="{right}px"
			aria-label="Consumption over time"
			aria-valuetext="{consumptionText(point.value)}, {point.from} to {point.on}"
		/>
	</div>
	<p><i class="winter"></i>Winter<i class="summer"></i>Summer</p>
</figure>

<style>
	figure {
		margin: 0;
		padding-bottom: 14px;
	}
	figcaption {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 16px;
		padding-bottom: 10px;
	}
	b {
		font-size: 21px;
		font-weight: 500;
	}
	span,
	p {
		color: var(--quiet);
		font-size: 15px;
	}
	.plot {
		position: relative;
	}
	svg {
		display: block;
		overflow: hidden;
	}
	text {
		fill: var(--quiet);
		font-size: 14px;
	}
	.grid {
		stroke: var(--ink);
		stroke-opacity: 0.09;
	}
	.line {
		fill: none;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.glow {
		stroke-width: 6;
		opacity: 0.6;
	}
	.cursor {
		stroke: var(--ink);
		stroke-opacity: 0.35;
	}
	circle {
		stroke: var(--page);
		stroke-width: 2.5;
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
	p {
		display: flex;
		align-items: center;
		padding-top: 6px;
	}
	i {
		width: 12px;
		height: 12px;
		margin-right: 7px;
		border-radius: 4px;
		opacity: 0.75;
	}
	.winter {
		background: var(--winter);
	}
	.summer {
		margin-left: 18px;
		background: var(--summer);
	}
</style>
