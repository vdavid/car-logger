<script lang="ts">
	import type { EnergyWords } from '../logic/energy';
	import { barShare } from '../logic/power';

	let { power }: { power: EnergyWords } = $props();
	const share = $derived(power.battery === 'rest' ? 0 : barShare(power.kw ?? 0));
</script>

<!-- From the middle: charging to the left, using to the right. -->
<div class={['bar', power.battery]} aria-hidden="true">
	<i style:transform="scaleX({share})"></i>
</div>

<style>
	.bar {
		position: relative;
		height: 10px;
		border-radius: 5px;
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
	i {
		position: absolute;
		inset: 0 0 0 50%;
		background: var(--use);
		transform-origin: left;
	}
	.in i {
		inset: 0 50% 0 0;
		background: var(--charge);
		transform-origin: right;
	}
	@media (prefers-reduced-motion: no-preference) {
		i {
			transition: transform 0.4s ease-out;
		}
	}
</style>
