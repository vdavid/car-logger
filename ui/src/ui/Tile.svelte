<script lang="ts">
	import { ageOf, numberOr } from '../logic/format';
	import type { IconName } from '../logic/icons';
	import type { Reading } from '../logic/reading';
	import Icon from './Icon.svelte';

	interface Props {
		label: string;
		icon?: IconName;
		reading: Reading;
		/** In place of the number. */
		value?: string;
		unit?: string;
		decimals?: number;
		warn?: boolean;
	}
	let { label, icon, reading, value, unit, decimals = 0, warn = false }: Props = $props();
</script>

<!-- A value the car doesn't tell leaves no gap. An old one dims, and says its age. -->
{#if reading.kind !== 'missing'}
	<div>
		<dt>
			{#if icon}<Icon name={icon} size={18} />{/if}{label}
		</dt>
		<dd class={{ old: reading.kind === 'old', warn: warn && reading.kind === 'live' }}>
			{value ?? numberOr(reading, decimals)}{#if unit}<span>{unit}</span>{/if}
		</dd>
		{#if reading.kind === 'old'}<p>{ageOf(reading)}</p>{/if}
	</div>
{/if}

<style>
	dt,
	p {
		color: var(--quiet);
		font-size: 15px;
		white-space: nowrap;
	}
	dt {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	dd {
		font-size: 30px;
		font-weight: 500;
		line-height: 1.2;
		white-space: nowrap;
	}
	span {
		margin-left: 4px;
		color: var(--quiet);
		font-size: 17px;
		font-weight: 400;
	}
</style>
