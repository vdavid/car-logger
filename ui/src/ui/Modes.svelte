<script lang="ts">
	import type { ModeWord } from '../logic/driveMode';
	import Icon from './Icon.svelte';

	let { modes }: { modes: ModeWord[] } = $props();
</script>

<!-- Next to the status line, on every screen: always the same place, so nothing moves when one comes or goes. -->
{#if modes.length}
	<ul>
		{#each modes as { word, name, icon } (word)}
			<li aria-label={name}><Icon name={icon} size={18} />{word}</li>
		{/each}
	</ul>
{/if}

<style>
	ul {
		display: flex;
		gap: 16px;
		margin-right: auto;
		padding: 0 0 0 24px;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 16px;
		font-weight: 600;
		letter-spacing: 0.04em;
	}
</style>
