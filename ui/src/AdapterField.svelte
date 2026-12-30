<script lang="ts">
	import { finds, tidyName } from './logic/adapter';

	interface Props {
		name: string;
		/** What's paired with the phone. Missing while the phone can't tell. */
		paired?: string[];
		onchange: (name: string) => void;
	}
	let { name, paired = [], onchange }: Props = $props();
	const found = $derived(paired.some((device) => finds(name, device)));

	function save(field: HTMLInputElement) {
		field.value = tidyName(field.value);
		if (field.value !== name) onchange(field.value);
	}
</script>

<section class="marked">
	<label for="adapter">Adapter’s Bluetooth name</label>
	<input
		id="adapter"
		type="text"
		value={name}
		maxlength="60"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		enterkeyhint="done"
		onchange={(event) => save(event.currentTarget)}
		onkeydown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
	/>
	{#if paired.length}
		<p>
			{found
				? 'Paired with this phone. Tap another one to use it:'
				: 'Not paired with this phone. These are:'}
		</p>
		<ul>
			{#each paired as device (device)}
				<li>
					<button aria-pressed={finds(name, device)} onclick={() => onchange(device)}>
						{device}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	section {
		display: grid;
		gap: 8px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	label,
	p {
		color: var(--quiet);
		font-size: 15px;
	}
	input {
		width: 100%;
		min-height: 48px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--raised);
		color: var(--ink);
		font: inherit;
		user-select: text;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 0;
		list-style: none;
	}
	li {
		max-width: 100%;
	}
	button {
		max-width: 100%;
		min-height: 48px;
		padding: 0 16px;
		overflow: hidden;
		border: 1px solid transparent;
		background: var(--line);
		color: var(--ink);
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	button[aria-pressed='true'] {
		border-color: var(--charge);
	}
</style>
