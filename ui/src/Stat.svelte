<script lang="ts">
	import { ageOf } from './logic/format';
	import type { Reading } from './logic/reading';

	interface Props {
		label: string;
		reading: Reading;
		value: string;
		unit?: string;
		note?: string;
		warn?: boolean;
	}
	let { label, reading, value, unit, note, warn = false }: Props = $props();
</script>

<div class={{ old: reading.kind === 'old', warn }}>
	<dt>{label}</dt>
	<dd>
		<span class="value">{value}</span>{#if unit && reading.kind !== 'missing'}<span class="unit">
				{unit}
			</span>{/if}
	</dd>
	<!-- Always there, so nothing jumps when a value gets old. -->
	<p>{ageOf(reading) ?? note ?? ''}</p>
</div>

<style>
	dt,
	p {
		color: var(--quiet);
		font-size: 15px;
	}
	p {
		min-height: 1.35em;
	}
	dd {
		white-space: nowrap;
	}
	.value {
		font-size: 30px;
		font-weight: 500;
		line-height: 1.2;
	}
	.unit {
		margin-left: 3px;
		color: var(--quiet);
	}
	.old .value {
		color: var(--old);
	}
	.warn .value,
	.warn p {
		color: var(--warn);
	}
</style>
