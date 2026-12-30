<script lang="ts">
	import type { Drive } from '../logic/history';
	import { clockTime, dayName } from '../logic/trips';
	import Icon from '../ui/Icon.svelte';

	interface Props {
		/** Oldest first. */
		drives: Drive[];
		drive: Drive;
		now: number;
		onpick: (id: string) => void;
	}
	let { drives, drive, now, onpick }: Props = $props();
	const index = $derived(drives.indexOf(drive));
</script>

<div>
	<button
		aria-label="Earlier drive"
		disabled={index <= 0}
		onclick={() => onpick(drives[index - 1].id)}
	>
		<Icon name="chevron-left" />
	</button>
	<p>{dayName(drive.from, now)}, {clockTime(drive.from)}–{clockTime(drive.to)}</p>
	<button
		aria-label="Later drive"
		disabled={index >= drives.length - 1}
		onclick={() => onpick(drives[index + 1].id)}
	>
		<Icon name="chevron-right" />
	</button>
</div>

<style>
	div {
		display: flex;
		align-items: center;
		justify-content: space-between;
		text-align: center;
	}
	button {
		display: grid;
		place-items: center;
		width: 52px;
		padding: 0;
		background: none;
		color: var(--ink);
	}
	button:disabled {
		opacity: 0.25;
	}
</style>
