<script lang="ts">
	import type { Live } from '../live.svelte';
	import { machineryNote, machineryRows } from '../logic/machinery';

	let { live }: { live: Live } = $props();
	const rows = $derived(machineryRows(live.drivetrain));
</script>

<!-- The numbers to the picture above. As high without them, so nothing jumps when a reading is late. -->
<section>
	<table>
		<tbody>
			{#each rows as { name, tone, speed, power } (name)}
				<tr>
					<th scope="row" class="tone-{tone}">{name}</th>
					<td>{speed}</td>
					<td class="power">{power ?? ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p>{machineryNote(live.drivetrain)}</p>
</section>

<style>
	section {
		min-height: 144px;
		padding: 12px 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 18px;
		white-space: nowrap;
	}
	th,
	td {
		padding: 4px 8px 4px 0;
		text-align: left;
	}
	th {
		font-weight: 600;
	}
	.power {
		padding-right: 0;
		color: var(--quiet);
		text-align: right;
	}
	p {
		padding-top: 6px;
		color: var(--quiet);
		font-size: 15px;
	}
	@media (orientation: landscape) {
		section {
			min-height: 118px;
		}
		table {
			font-size: 15px;
		}
	}
</style>
