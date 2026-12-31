<script lang="ts">
	import type { Live } from '../live.svelte';
	import { parseFaults } from '../logic/faultNames';
	import { ago, ageOf, faults, number, numberOr, upload } from '../logic/format';
	import { clockTime, dayName } from '../logic/trips';
	import { lowVolts, normalTrim, trimText } from '../logic/troubles';
	import { copyAge } from '../logic/crm';
	import { summary as healthOf } from '../logic/health';
	import type { Past } from '../history/past';
	import Icon from '../ui/Icon.svelte';
	import Maintenance from '../ui/Maintenance.svelte';
	import Row from '../ui/Row.svelte';
	import ServiceLog from '../ui/ServiceLog.svelte';

	interface Props {
		live: Live;
		onreadings: () => void;
		/** Opens a maintenance item's page. */
		ontask: (id: string) => void;
		onpast: (page: Past) => void;
	}
	let { live, onreadings, ontask, onpast }: Props = $props();
	const mil = $derived(live.last('mil'));
	const faultCount = $derived(live.last('fault_count'));
	const summary = $derived(faults(mil, faultCount));
	const codes = $derived(live.last('fault_codes'));
	const named = $derived(codes.kind === 'missing' ? [] : parseFaults(codes.text ?? ''));
	const bad = $derived(summary.bad || named.length > 0);
	/** No codes counts only when the car said so. */
	const clean = $derived(!bad && (summary.text === 'None' || codes.kind !== 'missing'));
	/** When the oldest of what the verdict rests on was read. Undefined while all of it is live. */
	const checkedAt = $derived.by(() => {
		const ages = [mil, faultCount, codes].flatMap((r) => (r.kind === 'old' ? [r.age] : []));
		return (bad || clean) && ages.length ? live.now - Math.max(...ages) : undefined;
	});

	const low = $derived(live.last('hv_block_min_v'));
	const high = $derived(live.last('hv_block_max_v'));
	const count = $derived(live.last('hv_block_count'));
	const spread = $derived(
		low.kind === 'missing' || high.kind === 'missing'
			? undefined
			: {
					volts: Math.max(0, (high.num ?? 0) - (low.num ?? 0)),
					text: `${number(low.num ?? 0, 2)} and ${number(high.num ?? 0, 2)} V`,
					age: ageOf(low) ?? ageOf(high)
				}
	);
	/** Off the road only, like every button. */
	const opens = $derived((page: Past) => (live.driving ? undefined : () => onpast(page)));

	const health = $derived(healthOf(live.findings));
	const egr = $derived(live.findings.find(({ id }) => id === 'egr'));

	const volts = $derived(live.last('battery_12v'));
	/** The adapter may be off by a volt, so the car's own number decides. */
	const own = $derived(live.last('system_12v'));
	const weak = $derived(own.kind === 'live' && (own.num ?? 0) < lowVolts);
	const trim = $derived(live.last('fuel_trim_long_pct'));
	const cleared = $derived(live.last('since_codes_cleared_km'));
	const sent = $derived(live.car ? upload(live.car.upload, live.now) : undefined);
	const records = $derived(live.records);
	const age = $derived(copyAge(live.crm, live.now));
	const lasting = (ms: number) => `For ${ago(Math.max(1000, ms)).replace(' ago', '')}`;
	const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
</script>

<div class="service">
	<div>
		{#if named.length}
			<ul>
				{#each named as { code, name } (code)}
					<li><b>{name}</b> <span>{code}</span></li>
				{/each}
			</ul>
		{/if}
		{#if records?.maintenance.length}
			<Maintenance
				car={records}
				attention={live.attention}
				now={live.now}
				driving={live.driving}
				{age}
				{ontask}
			/>
		{/if}
	</div>

	<div>
		<dl>
			<Row
				label="Health"
				icon="list-check"
				value={live.health || health.state !== 'fine' ? health.text : 'Not known yet'}
				warn={health.state === 'bad'}
				onopen={opens('health')}
				note={live.health
					? 'From all drives so far, with what to do next'
					: 'Getting it from the drives…'}
			/>
			{#if egr}
				<Row
					label="EGR flow"
					icon="engine"
					value={egr.value}
					warn={egr.state === 'bad'}
					onopen={opens('egr')}
					note="{egr.verdict}. The car’s own test{egr.at
						? `, ${ago(Math.max(0, live.now - egr.at))}`
						: ''}"
				/>
			{/if}
			{#if bad || clean}
				<Row
					label="Fault codes"
					icon="engine"
					value={summary.bad ? summary.text : named.length ? String(named.length) : 'None'}
					onopen={opens('faults')}
					warn={bad}
					old={!bad && checkedAt !== undefined}
					note={[
						cleared.kind === 'missing' ? undefined : `Cleared ${numberOr(cleared)} km ago`,
						checkedAt === undefined
							? undefined
							: `Last check: ${dayName(checkedAt, live.now)}, ${clockTime(checkedAt)}`
					]
						.filter(Boolean)
						.join('. ')}
				/>
			{:else if cleared.kind !== 'missing'}
				<Row
					label="Fault codes cleared"
					icon="engine"
					value="{numberOr(cleared)} km ago"
					onopen={opens('faults')}
				/>
			{/if}
			{#if spread}
				<Row
					label="Battery blocks"
					icon="battery-3"
					onopen={opens('blocks')}
					value="{number(spread.volts, 2)} V apart"
					old={!!spread.age}
					note="{count.kind === 'missing'
						? 'All'
						: `All ${numberOr(count)}`} between {spread.text}{spread.age
						? `. Read ${spread.age}`
						: ''}"
				/>
			{/if}
			{#if volts.kind !== 'missing'}
				<Row
					label="12 V battery"
					onopen={opens('twelve')}
					icon="battery-automotive"
					value="{numberOr(volts, 1)} V"
					warn={weak}
					old={volts.kind === 'old'}
					note={weak
						? 'Low, so charge it soon'
						: `At the OBD port${volts.kind === 'old' ? `, ${ageOf(volts)}` : ''}`}
				/>
			{/if}
			{#if trim.kind !== 'missing'}
				<!-- No warning color until this car's normal is known. -->
				<Row
					label="Fuel mixture"
					icon="droplet-half"
					value={trimText(trim.num ?? 0)}
					old={trim.kind === 'old'}
					note={[
						Math.abs(trim.num ?? 0) > normalTrim
							? `More than the normal ${normalTrim}%`
							: `Up to ${normalTrim}% either way is normal`,
						ageOf(trim)
					]
						.filter(Boolean)
						.join(', ')}
				/>
			{/if}
			<Row
				label="Connection"
				icon="bluetooth"
				value={live.words.status}
				note={live.car?.link.detail ??
					(live.car ? lasting(live.now - live.car.link.since) : undefined)}
			/>
			{#if sent}
				<Row
					label="Upload"
					icon="cloud-up"
					value={live.car?.upload.sending ? 'Sending now' : sent.main}
					note={live.car?.upload.error ?? (sent.note ? capital(sent.note) : undefined)}
				/>
			{/if}
		</dl>
		{#if records?.service.length}
			<ServiceLog
				entries={records.service}
				driving={live.driving}
				age={records.maintenance.length ? undefined : age}
			/>
		{/if}
		{#if live.info && !live.driving}
			<button class="all marked" onclick={onreadings}>
				<Icon name="list-search" />
				All readings
				<Icon name="chevron-right" />
			</button>
		{:else if live.info}
			<p class="all marked"><Icon name="list-search" />All readings</p>
		{/if}
	</div>
</div>

<style>
	ul {
		display: grid;
		gap: 12px;
		padding: 4px 0 26px;
		list-style: none;
	}
	li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		font-size: 21px;
	}
	b {
		font-weight: 600;
	}
	li span {
		color: var(--quiet);
		font-size: 17px;
	}
	.all {
		--icon-top: calc(50% - 11px);
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		min-height: 64px;
		padding: 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
	}
	p.all {
		color: var(--quiet);
	}
	@media (orientation: landscape) {
		.service {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
			column-gap: 40px;
			height: 100%;
			overflow: hidden auto;
		}
	}
</style>
