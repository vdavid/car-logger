<script lang="ts">
	import type { IconName } from '../logic/icons';
	import Icon from './Icon.svelte';

	let { text, age, icon }: { text: string; age?: string; icon?: IconName } = $props();
</script>

<!-- Over something from the CRM, or a part of a guide. `age` is there only when the copy is old enough to matter. -->
<h2>
	{#if icon}<Icon name={icon} size={18} />{/if}{text}{#if age}<span>{age}</span>{/if}
</h2>

<style>
	h2 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 8px;
		padding: 26px 0 10px;
		color: var(--quiet);
		font-size: 15px;
	}
	span {
		margin-left: auto;
		color: var(--soon);
	}
</style>
