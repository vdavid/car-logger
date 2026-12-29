<script lang="ts">
	import { innerRadius, limitDigits, overtaking, signRed, signYellow } from './signArt';

	/** A limit in km/h, or no overtaking without one. */
	let { limit, label }: { limit?: number; label: string } = $props();
	const art = $derived(limit === undefined ? overtaking : (limitDigits[limit] ?? []));
</script>

<svg viewBox="-50 -50 100 100" role="img" aria-label={label}>
	<circle r="50" fill={signRed} />
	<circle r={innerRadius} fill={signYellow} />
	{#each art as { d, fill }, i (i)}<path {d} {fill} />{/each}
</svg>

<style>
	svg {
		display: block;
		width: 100%;
	}
</style>
