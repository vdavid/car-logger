<script lang="ts">
	import type { IconName } from './logic/icons';
	import Icon from './ui/Icon.svelte';

	interface Props {
		label: string;
		icon: IconName;
		note: string;
		on: boolean;
		onchange: (on: boolean) => void;
	}
	let { label, icon, note, on, onchange }: Props = $props();
</script>

<label class="marked">
	<Icon name={icon} />
	<span class="words">{label}<small>{note}</small></span>
	<input
		type="checkbox"
		role="switch"
		checked={on}
		onchange={(event) => onchange(event.currentTarget.checked)}
	/>
</label>

<style>
	label {
		display: flex;
		align-items: center;
		--icon-top: calc(50% - 11px);
		gap: 20px;
		min-height: 64px;
		padding: 12px 0;
		border-top: 1px solid var(--line);
	}
	.words {
		flex: 1;
	}
	small {
		display: block;
		color: var(--quiet);
		font-size: 15px;
	}
	input {
		position: relative;
		flex: none;
		width: 60px;
		height: 36px;
		margin: 0;
		border-radius: 18px;
		background: var(--line);
		appearance: none;
	}
	input::before {
		position: absolute;
		inset: 5px auto auto 5px;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		background: var(--quiet);
		content: '';
	}
	input:checked {
		background: var(--charge);
	}
	input:checked::before {
		inset: 5px 5px auto auto;
		background: var(--page);
	}
</style>
