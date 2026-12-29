<script lang="ts">
	import { groupsOf, type Stop } from '../logic/guide';
	import Tick from '../ui/Tick.svelte';

	interface Props {
		stops: Stop[];
		done: string[];
		/** The step that's open. */
		at?: number;
		onopen: (index: number) => void;
		ontick: (key: string) => void;
	}
	let { stops, done, at, onopen, ontick }: Props = $props();
	const groups = $derived(groupsOf(stops));
</script>

<!-- All steps of a guide: a tap on one goes there, and its box ticks it. -->
{#each groups as { title, turn, stops }, i (i)}
	<h3>{turn ?? title}</h3>
	{#each stops as { stop, index } (stop.key)}
		<Tick
			text={stop.step.do}
			on={done.includes(stop.key)}
			here={index === at}
			onopen={() => onopen(index)}
			ontick={() => ontick(stop.key)}
		/>
	{/each}
{/each}

<style>
	h3 {
		padding: 22px 0 10px;
		color: var(--quiet);
		font-size: 15px;
	}
	h3:first-child {
		padding-top: 8px;
	}
</style>
