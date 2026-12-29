<script lang="ts">
	import type { Live } from '../live.svelte';
	import { restFacts } from '../logic/consumption';
	import Icon from './Icon.svelte';

	let { live }: { live: Live } = $props();
	const facts = $derived(restFacts(live.tank, live.season, live.trip, !live.estimated));
</script>

<dl>
	{#each facts as { label, icon, value, unit, color } (label)}
		<div>
			<dt><Icon name={icon} size={18} />{label}</dt>
			<dd style:color>{value}<span>{unit}</span></dd>
		</div>
	{/each}
</dl>

<style>
	/* As high as the total km that it stands in for. */
	dl {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		height: 58px;
		overflow: hidden;
		white-space: nowrap;
	}
	dt {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--quiet);
		font-size: 15px;
		line-height: 20px;
	}
	dd {
		font-size: 28px;
		font-weight: 500;
		line-height: 34px;
	}
	span {
		margin-left: 4px;
		color: var(--quiet);
		font-size: 16px;
		font-weight: 400;
	}
	@media (prefers-reduced-motion: no-preference) {
		dl {
			animation: come 0.3s ease-out;
		}
	}
	@keyframes come {
		from {
			opacity: 0;
		}
	}
</style>
