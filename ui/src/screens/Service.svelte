<script lang="ts">
	import type { Live } from '../live.svelte';
	import { parseFaults } from '../logic/faultNames';
	import { ago, ageOf, faults, number, numberOr, upload } from '../logic/format';
	import { clockTime, dayName } from '../logic/trips';
	import { lowVolts, normalTrim, spreadOf, trimText, wideSpread } from '../logic/troubles';
	import { copyAge } from '../logic/crm';
	import Maintenance from '../ui/Maintenance.svelte';
	import Row from '../ui/Row.svelte';
	import ServiceLog from '../ui/ServiceLog.svelte';

	let { live, onreadings }: { live: Live; onreadings: () => void } = $props();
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
					...spreadOf(low.num ?? 0, high.num ?? 0),
					text: `${number(low.num ?? 0, 2)} and ${number(high.num ?? 0, 2)} V`,
					age: ageOf(low) ?? ageOf(high)
				}
	);
	/** The scale ends at twice the limit, so the limit is in the middle. */
	const spreadShare = $derived(spread ? Math.min(1, spread.volts / (2 * wideSpread)) : 0);

	const volts = $derived(live.last('battery_12v'));
	const weak = $derived(volts.kind === 'live' && (volts.num ?? 0) < lowVolts);
	const trim = $derived(live.last('fuel_trim_long_pct'));
	const cleared = $derived(live.last('since_codes_cleared_km'));
	const sent = $derived(live.car ? upload(live.car.upload, live.now) : undefined);
	const records = $derived(live.records);
	const age = $derived(copyAge(live.crm, live.now));
	/** What the CRM calls bad and nobody snoozed counts too, or the headline would say that all is good above something overdue. */
	const overdue = $derived(live.attention.dots.length);
	const issues = $derived((bad ? 1 : 0) + (spread?.wide ? 1 : 0) + (weak ? 1 : 0) + overdue);
	const counts = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
	const title = $derived(
		issues
			? `${counts[issues - 1] ?? issues} ${issues === 1 ? 'thing' : 'things'} to look at`
			: clean
				? checkedAt === undefined
					? 'All good'
					: 'All good at the last check'
				: 'Not checked yet'
	);
	const lasting = (ms: number) => `For ${ago(Math.max(1000, ms)).replace(' ago', '')}`;
	const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
</script>

<div class="service">
	<div>
		<section class="verdict">
			<h1 class={{ warn: issues, then: checkedAt !== undefined }}>{title}</h1>
			{#if checkedAt !== undefined}
				<p>
					Last check: {dayName(checkedAt, live.now)}, {clockTime(checkedAt)} ({ago(
						live.now - checkedAt
					)})
				</p>
			{:else if !issues && !clean}
				<p>The app checks when the car is on.</p>
			{/if}
			{#if named.length}
				<ul>
					{#each named as { code, name } (code)}
						<li><b>{name}</b> <span>{code}</span></li>
					{/each}
				</ul>
			{/if}
		</section>
		{#if records?.maintenance.length}
			<Maintenance
				car={records}
				attention={live.attention}
				now={live.now}
				driving={live.driving}
				{age}
			/>
		{/if}
	</div>

	<div>
		<dl>
			{#if bad || clean}
				<Row
					label="Fault codes"
					value={summary.bad ? summary.text : named.length ? String(named.length) : 'None'}
					warn={bad}
					old={!bad && checkedAt !== undefined}
					note={cleared.kind === 'missing' ? undefined : `Cleared ${numberOr(cleared)} km ago`}
				/>
			{:else if cleared.kind !== 'missing'}
				<Row label="Fault codes cleared" value="{numberOr(cleared)} km ago" />
			{/if}
			{#if spread}
				<Row
					label="Battery blocks"
					value="{number(spread.volts, 2)} V apart"
					warn={spread.wide && !spread.age}
					old={!!spread.age}
					note="{count.kind === 'missing'
						? 'All'
						: `All ${numberOr(count)}`} between {spread.text}. {spread.age
						? `Read ${spread.age}`
						: spread.wide
							? 'Worth a look'
							: 'Nicely even'}"
				>
					<div class={['scale', { wide: spread.wide }]} aria-hidden="true">
						<i style:width="{spreadShare * 100}%"></i>
					</div>
				</Row>
			{/if}
			{#if volts.kind !== 'missing'}
				<Row
					label="12 V battery"
					value="{numberOr(volts, 1)} V"
					warn={weak}
					old={volts.kind === 'old'}
					note={ageOf(volts) ?? (weak ? 'Low, so charge it soon' : undefined)}
				/>
			{/if}
			{#if trim.kind !== 'missing'}
				<!-- No warning color until this car's normal is known. -->
				<Row
					label="Fuel mixture"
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
				value={live.words.status}
				note={live.car?.link.detail ??
					(live.car ? lasting(live.now - live.car.link.since) : undefined)}
			/>
			{#if sent}
				<Row
					label="Upload"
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
			<button class="all" onclick={onreadings}>
				All readings
				<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
					<path d="M9 5l7 7-7 7" />
				</svg>
			</button>
		{:else if live.info}
			<p class="all">All readings</p>
		{/if}
	</div>
</div>

<style>
	h1 {
		font-size: 44px;
		font-weight: 500;
		line-height: 1.1;
		letter-spacing: -0.02em;
	}
	/* From an earlier day, so it doesn't shout. */
	h1.then {
		font-size: 32px;
	}
	.verdict {
		padding: 4px 0 26px;
	}
	.verdict p {
		padding-top: 4px;
		color: var(--quiet);
		font-size: 19px;
	}
	ul {
		display: grid;
		gap: 12px;
		padding: 20px 0 0;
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
	.all svg {
		fill: none;
		stroke: var(--quiet);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.scale {
		position: relative;
		grid-column: 1 / -1;
		height: 8px;
		margin-top: 10px;
		border-radius: 4px;
		background: var(--line);
	}
	/* The limit. */
	.scale::after {
		position: absolute;
		inset: -3px auto -3px 50%;
		width: 2px;
		background: var(--quiet);
		content: '';
	}
	.scale i {
		display: block;
		height: 100%;
		border-radius: 4px;
		background: var(--charge);
	}
	.wide i {
		background: var(--warn);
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
