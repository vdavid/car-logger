<script lang="ts">
	import { onMount } from 'svelte';
	import type { CarNative, CarState } from './bridge';
	import CarView from './car/CarView.svelte';
	import type { ModelCredit } from './car/scene';
	import { doorsLine, openings, openness } from './logic/doors';
	import * as format from './logic/format';
	import { nextMode, parked, type Mode } from './logic/mode';
	import { barShare, engineOn, packVolts, powerFlow } from './logic/power';
	import { clock, read } from './logic/reading';
	import { screenFor } from './logic/screen';
	import Settings from './Settings.svelte';
	import Stat from './Stat.svelte';

	let car = $state.raw<CarState | null>(null);
	let receivedAt = 0;
	let now = $state(0);
	let mode = $state.raw<Mode>(parked);
	let credit = $state.raw<ModelCredit | null>(null);
	let settings = $state(false);

	function tick() {
		if (!car) return;
		now = clock(car, receivedAt, Date.now());
		const next = nextMode(mode, car, now);
		// Setting off brings the speed back without a tap.
		if (next.driving && !mode.driving) settings = false;
		mode = next;
	}
	onMount(() => {
		window.car = {
			receive(state) {
				car = state;
				receivedAt = Date.now();
				tick();
			},
			back() {
				settings = false;
			}
		};
		window.CarNative?.ready();
		// Values age even when the app sends nothing.
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	});

	const call = (name: keyof CarNative & ('connect' | 'disconnect' | 'openBluetoothSettings')) =>
		window.CarNative?.[name]();

	const phase = $derived(car?.link.phase);
	const driving = $derived(mode.driving);
	const awake = $derived((phase === 'live' || driving) && car?.settings.keepScreenOn !== false);
	$effect(() => window.CarNative?.setKeepScreenOn(awake));
	$effect(() => window.CarNative?.settingsOpen(settings));

	/** A signal the car never sent leaves no gap. One that stopped coming gets a dash. */
	const has = (key: string) => car?.signals[key] !== undefined;
	const get = (key: string) => read(car, key, now);
	const screen = $derived(screenFor(phase, driving));
	const notice = $derived(screen.message);
	const action = $derived(notice?.action);
	const speed = $derived(get('speed_kmh'));
	const gear = $derived(get('gear'));
	const odo = $derived(get('odometer_km'));
	const charge = $derived(get('hv_soc_pct'));
	const rpm = $derived(get('rpm'));
	const coolant = $derived(get('coolant_c'));
	const volts = $derived(get('battery_12v'));
	const fuel = $derived(get('fuel_pct'));
	const outside = $derived(get('outside_c'));
	const low = $derived(get('hv_block_min_v'));
	const high = $derived(get('hv_block_max_v'));
	const faults = $derived(format.faults(get('mil'), get('fault_count')));
	const engine = $derived(engineOn(rpm));
	/** The tile may show the last known one, dimmed. The power flow may not. */
	const lastEngine = $derived(rpm.kind === 'missing' ? undefined : (rpm.num ?? 0) > 0);
	const current = $derived(get('hv_current_a'));
	const flow = $derived(
		powerFlow(current, rpm, speed, packVolts(low, high, get('hv_block_count')))
	);
	const doors = $derived(openness(car, now));
	const doorsKnown = $derived(openings.some(({ key }) => has(key)));
	const doorsText = $derived(
		doorsKnown
			? doorsLine(doors)
			: { text: driving || phase !== 'live' ? '' : 'I can’t read the doors yet', open: false }
	);
	const cleared = $derived(get('since_codes_cleared_km'));
	const trip = $derived(format.tripKm(car?.trip?.startKm, odo));
	const upload = $derived(car ? format.upload(car.upload, now) : null);
	const hot = $derived(coolant.kind !== 'missing' && (coolant.num ?? 0) >= 110);
	const spread = $derived(
		low.kind === 'missing' ||
			high.kind === 'missing' ||
			low.num === undefined ||
			high.num === undefined
			? undefined
			: { low: low.num, high: high.num, age: format.ageOf(low) ?? format.ageOf(high) }
	);
</script>

<main class={{ driving, message: !!notice }}>
	<header>
		<p class={['status', { live: phase === 'live' }]}>{screen.status}</p>
		{#if driving && faults.bad}<p class="fault">{faults.text}</p>{/if}
		<button class="cog" aria-label="Settings" onclick={() => (settings = true)}>
			<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
				<circle cx="12" cy="12" r="3.2" />
				<path
					d="M10.3 2.5h3.4l.5 2.7 1.9.8 2.3-1.6 2.4 2.4-1.6 2.3.8 1.9 2.7.5v3.4l-2.7.5-.8 1.9 1.6 2.3-2.4 2.4-2.3-1.6-1.9.8-.5 2.7h-3.4l-.5-2.7-1.9-.8-2.3 1.6-2.4-2.4 1.6-2.3-.8-1.9-2.7-.5v-3.4l2.7-.5.8-1.9-1.6-2.3 2.4-2.4 2.3 1.6 1.9-.8z"
					transform="translate(1.2 1.08) scale(.9)"
				/>
			</svg>
		</button>
	</header>

	{#if driving}
		<section class="speed">
			<p class={['big', { old: speed.kind === 'old' }]}>{format.numberOr(speed)}</p>
			<p class="unit">km/h<br /><small>{format.ageOf(speed) ?? ''}</small></p>
			{#if has('gear')}
				<p class={['gear', { old: gear.kind === 'old' }]}>
					{gear.kind === 'missing' ? format.dash : (gear.text ?? format.dash)}
					<span>Gear</span>
				</p>
			{/if}
		</section>
	{/if}

	<section class="odo">
		<h1>Total</h1>
		<p class={['km', { old: odo.kind === 'old' }]}>
			{odo.kind === 'missing' || odo.num === undefined ? format.dash : format.odometer(odo.num)}
			<span>km</span>
		</p>
		<p class="note">
			{format.ageOf(odo) ?? (trip === undefined ? '' : `${format.number(trip)} km this trip`)}
		</p>
	</section>

	<div class="stage">
		<CarView {driving} {doors} bind:credit />
		<p class={['doors', { warn: doorsText.open }]}>{doorsText.text}</p>
	</div>

	{#if notice}
		<section class="notice">
			<h2>{notice.title}</h2>
			<p>{notice.body}</p>
			{#if car?.link.detail}<p class="detail">{car.link.detail}</p>{/if}
			{#if action}<button onclick={() => call(action.call)}>{action.label}</button>{/if}
		</section>
	{:else}
		<section class="energy">
			<p class={['charge', { old: charge.kind === 'old' }]}>
				{format.numberOr(charge)}<span>%</span>
			</p>
			<div class="flow {flow.direction}">
				{#if current.kind === 'missing'}
					<p>Hybrid battery</p>
					<p class="ends">{format.ageOf(charge) ?? ''}</p>
				{:else}
					<p>
						<span>{flow.text}</span>
						{#if flow.direction === 'in' || flow.direction === 'out'}
							<span class="kw">{format.number(flow.kw, flow.kw < 10 ? 1 : 0)} kW</span>
						{/if}
					</p>
					<div class="bar" aria-hidden="true">
						<i style:width="{barShare(flow.kw) * 50}%"></i>
					</div>
					<p class="ends">
						<span>{format.ageOf(charge) ? `Charge: ${format.ageOf(charge)}` : 'Charging'}</span>
						<span>In use</span>
					</p>
				{/if}
			</div>
		</section>

		<dl class="stats">
			<Stat
				label="Engine"
				reading={rpm}
				value={lastEngine === undefined ? format.dash : lastEngine ? 'On' : 'Off'}
				note={engine ? `${format.numberOr(rpm)} rpm` : ''}
			/>
			<Stat
				label="Coolant"
				reading={coolant}
				value={format.numberOr(coolant)}
				unit="°C"
				note={hot ? 'Hot' : ''}
				warn={hot}
			/>
			<Stat label="12 V battery" reading={volts} value={format.numberOr(volts, 1)} unit="V" />
			{#if has('fuel_pct')}
				<Stat label="Fuel" reading={fuel} value={format.numberOr(fuel)} unit="%" />
			{:else}
				<Stat label="Outside" reading={outside} value={format.numberOr(outside)} unit="°C" />
			{/if}
		</dl>
	{/if}

	{#if !driving && car}
		<dl class="details">
			{#if !notice && spread}
				<div>
					<dt>Battery blocks</dt>
					<dd class={{ old: !!spread.age }}>
						{format.number(spread.low, 2)}–{format.number(spread.high, 2)} V
						<span>{spread.age ?? `${format.number(spread.high - spread.low, 2)} V apart`}</span>
					</dd>
				</div>
			{/if}
			{#if !notice && has('fuel_pct') && has('outside_c')}
				<div>
					<dt>Outside</dt>
					<dd class={{ old: outside.kind === 'old' }}>
						{format.numberOr(outside)}{outside.kind === 'missing' ? '' : ' °C'}
						<span>{format.ageOf(outside) ?? ''}</span>
					</dd>
				</div>
			{/if}
			{#if !notice || faults.text !== format.dash}
				<div>
					<dt>Fault codes</dt>
					<dd class={{ warn: faults.bad, old: !!faults.age }}>
						{faults.text}
						<span>
							{faults.age ??
								(!faults.bad && faults.text !== format.dash && cleared.kind !== 'missing'
									? `cleared ${format.numberOr(cleared)} km ago`
									: '')}
						</span>
					</dd>
				</div>
			{/if}
			{#if trip !== undefined && car.trip}
				<div>
					<dt>This trip</dt>
					<dd>
						{format.number(trip)} km
						<span>started {format.ago(Math.max(0, now - car.trip.startedAt))}</span>
					</dd>
				</div>
			{/if}
			<div>
				<dt>Upload</dt>
				<dd>{upload?.main} <span>{upload?.note ?? ''}</span></dd>
			</div>
		</dl>
	{/if}
</main>

{#if settings}
	<Settings {car} {now} {driving} {credit} onclose={() => (settings = false)} />
{/if}

<style>
	main {
		--gap: 20px;
		display: grid;
		height: 100%;
		padding: env(safe-area-inset-top) max(var(--gap), env(safe-area-inset-right))
			max(12px, env(safe-area-inset-bottom)) max(var(--gap), env(safe-area-inset-left));
		overflow: hidden auto;
		grid-template:
			'top' auto 'odo' auto 'stage' minmax(240px, 1fr)
			'energy' auto 'stats' auto 'details' auto / minmax(0, 1fr);
	}
	main.driving {
		grid-template:
			'top' auto 'speed' auto 'stage' minmax(200px, 1fr)
			'odo' auto 'energy' auto 'stats' auto / minmax(0, 1fr);
	}

	header {
		grid-area: top;
		display: flex;
		align-items: center;
		gap: 16px;
		min-height: 52px;
	}
	.status {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-right: auto;
		color: var(--quiet);
	}
	.status::before {
		width: 9px;
		height: 9px;
		border: 2px solid var(--quiet);
		border-radius: 50%;
		content: '';
	}
	.status.live::before {
		border-color: var(--charge);
		background: var(--charge);
	}
	.fault {
		color: var(--warn);
		font-weight: 600;
	}
	.cog {
		display: grid;
		place-items: center;
		width: 52px;
		margin-right: -14px;
		padding: 0;
		background: none;
	}
	.cog svg {
		fill: none;
		stroke: var(--quiet);
		stroke-width: 1.8;
		stroke-linejoin: round;
	}

	.old {
		color: var(--old);
	}
	.warn {
		color: var(--warn);
	}

	.speed {
		grid-area: speed;
		display: flex;
		align-items: flex-end;
		gap: 12px;
	}
	.big {
		font-size: 150px;
		font-weight: 500;
		line-height: 0.86;
		letter-spacing: -0.04em;
	}
	.speed .unit {
		min-height: 2.7em;
		color: var(--quiet);
		font-size: 19px;
		white-space: nowrap;
	}
	.speed small {
		font-size: 15px;
	}
	.gear {
		display: grid;
		margin-left: auto;
		justify-items: center;
		font-size: 72px;
		font-weight: 500;
		line-height: 1;
	}
	.gear span {
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
		line-height: 1.5;
	}

	.odo {
		grid-area: odo;
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: baseline;
	}
	.odo h1,
	.odo .note {
		color: var(--quiet);
	}
	.odo .note {
		grid-area: 1 / 2;
	}
	.km {
		grid-column: 1 / -1;
		font-size: 68px;
		font-weight: 500;
		line-height: 1.05;
		letter-spacing: -0.02em;
		white-space: nowrap;
	}
	.km span {
		color: var(--quiet);
		font-size: 26px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.driving .km {
		font-size: 56px;
	}

	.stage {
		grid-area: stage;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		/* To the screen's edges, so the light on the floor isn't cut. */
		margin: 0 calc(-1 * var(--gap));
	}
	.doors {
		min-height: calc(1.35em + 8px);
		padding-bottom: 8px;
		color: var(--quiet);
		text-align: center;
	}
	.doors.warn {
		color: var(--warn);
		font-weight: 600;
	}

	.energy {
		grid-area: energy;
		display: flex;
		align-items: center;
		gap: 24px;
		padding: 14px 0 12px;
	}
	.charge {
		font-size: 56px;
		font-weight: 500;
		line-height: 1;
	}
	.charge span {
		color: var(--quiet);
		font-size: 26px;
		font-weight: 400;
	}
	.flow {
		flex: 1;
		min-width: 0;
	}
	.flow p {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		white-space: nowrap;
	}
	.kw,
	.ends {
		color: var(--quiet);
	}
	.ends {
		font-size: 15px;
	}
	.bar {
		position: relative;
		height: 12px;
		margin: 6px 0 4px;
		border-radius: 6px;
		background: var(--line);
		overflow: hidden;
	}
	.bar::after {
		position: absolute;
		inset: 0 auto 0 calc(50% - 1px);
		width: 2px;
		background: var(--quiet);
		content: '';
	}
	.bar i {
		position: absolute;
		inset: 0 auto 0 50%;
		background: var(--use);
	}
	.in .bar i {
		inset: 0 50% 0 auto;
		background: var(--charge);
	}
	.unknown .bar::after,
	.unknown .bar i,
	.rest .bar i {
		display: none;
	}
	.unknown > p:first-child {
		color: var(--quiet);
	}

	.stats {
		grid-area: stats;
		display: grid;
		grid-template-columns: repeat(4, auto);
		justify-content: space-between;
		gap: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--line);
	}

	.details {
		grid-area: details;
	}
	.details div {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.details dt,
	.details dd span {
		color: var(--quiet);
	}
	.details dd {
		text-align: right;
	}
	.details dd span:not(:empty) {
		margin-left: 8px;
	}

	.notice {
		grid-area: energy;
		display: grid;
		justify-items: start;
		gap: 8px;
		padding: 16px 0 24px;
	}
	.notice h2 {
		font-size: 28px;
		font-weight: 600;
		line-height: 1.2;
	}
	.notice p {
		max-width: 34em;
		font-size: 18px;
	}
	.notice .detail {
		color: var(--quiet);
	}
	.notice button {
		margin-top: 8px;
	}

	@media (orientation: landscape) {
		main {
			--gap: 28px;
			column-gap: 28px;
			grid-template:
				'top top' auto
				'odo energy' auto
				'stage stats' auto
				'stage details' minmax(0, 1fr)
				/ minmax(0, 1fr) minmax(0, 1fr);
		}
		main.message {
			grid-template:
				'top top' auto
				'odo energy' auto
				'stage energy' auto
				'stage details' minmax(0, 1fr)
				/ minmax(0, 1fr) minmax(0, 1fr);
		}
		main.driving {
			grid-template:
				'top stage' auto
				'speed stage' minmax(0, 1fr)
				'odo energy' auto
				'odo stats' auto
				/ minmax(0, 1fr) minmax(0, 1fr);
		}
		header {
			min-height: 48px;
		}
		.stage {
			margin-right: 0;
		}
		/* Under the cog: the car needs the height. */
		.driving .stage {
			margin: 0;
		}
		.driving header {
			grid-column: 1 / -1;
			grid-row: 1;
			z-index: 1;
			pointer-events: none;
		}
		.driving .cog {
			pointer-events: auto;
		}
		.driving .big {
			font-size: 190px;
		}
		.driving .speed {
			align-items: center;
		}
		.driving .odo {
			align-self: end;
		}
		.driving .km {
			font-size: 68px;
		}
		.details div {
			padding: 5px 0;
		}
		.stats {
			padding-bottom: 6px;
		}
		.notice {
			padding-top: 4px;
		}
	}
</style>
