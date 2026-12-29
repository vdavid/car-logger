<script lang="ts">
	import { onMount } from 'svelte';
	import type { Live } from './live.svelte';
	import { groupIcon } from './logic/icons';
	import { columnsOf, rawLine, readingsOf } from './logic/readings';
	import Icon from './ui/Icon.svelte';
	import More from './ui/More.svelte';
	import Sheet from './ui/Sheet.svelte';

	let { live, onclose }: { live: Live; onclose: () => void } = $props();
	let query = $state('');
	/** The one row that shows where it comes from. */
	let opened = $state<string | null>(null);
	/** Groups whose raw answers are out. */
	let unfolded = $state<string[]>([]);
	const found = $derived(readingsOf(live.info ?? {}, live.car, live.now, query));
	const toggle = (group: string) =>
		(unfolded = unfolded.includes(group)
			? unfolded.filter((name) => name !== group)
			: [...unfolded, group]);

	onMount(() => {
		window.CarNative?.readingsOpen(true);
		return () => window.CarNative?.readingsOpen(false);
	});
</script>

<Sheet title="All readings" back {onclose}>
	<input
		type="search"
		placeholder="Search by name or key"
		aria-label="Search by name or key"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		bind:value={query}
	/>
	{#if !found.length}
		<p class="empty">
			{query.trim()
				? `Nothing matches “${query.trim()}”.`
				: 'No readings yet. They come in while the car is on.'}
		</p>
	{/if}
	<div class="groups">
		{#each columnsOf(found) as column, i (i)}
			<div>
				{#each column as group (group.name)}
					<section>
						<h3><i><Icon name={groupIcon(group.name)} /></i>{group.name}</h3>
						{#each group.rows as row (row.key)}
							<button
								class="row"
								aria-expanded={opened === row.key}
								onclick={() => (opened = opened === row.key ? null : row.key)}
							>
								<span class="name">{row.name}</span>
								<span class={['value', { old: row.age }]}>{row.value}</span>
								{#if row.age}<span class="age">{row.age}</span>{/if}
							</button>
							{#if opened === row.key}
								<dl>
									<dt>Key</dt>
									<dd>{row.key}</dd>
									<dt>Request</dt>
									<dd>{row.request}</dd>
									<dt>Asked for</dt>
									<dd>{row.pace}</dd>
									<dt>Last change</dt>
									<dd>{row.changed}</dd>
								</dl>
							{/if}
						{/each}
						{#if group.raw.length}
							<div class="raw">
								<More
									label={rawLine(group.raw.length, group.rows.length > 0)}
									open={unfolded.includes(group.name)}
									onclick={() => toggle(group.name)}
								/>
								{#if unfolded.includes(group.name)}
									<ul>
										{#each group.raw as { key, name, text } (key)}
											<li>{name}<code>{text}</code></li>
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
					</section>
				{/each}
			</div>
		{/each}
	</div>
</Sheet>

<style>
	input {
		width: 100%;
		height: 52px;
		/* Room for its outline under the title. */
		margin-top: 4px;
		padding: 0 16px;
		border: 0;
		border-radius: 12px;
		background: var(--raised);
		color: var(--ink);
		font: inherit;
		user-select: text;
	}
	input::placeholder {
		color: var(--quiet);
	}
	.empty {
		padding: 24px 0;
		color: var(--quiet);
		font-size: 19px;
	}
	section {
		padding-top: 26px;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 12px;
		padding-bottom: 8px;
		font-size: 22px;
		font-weight: 600;
	}
	i {
		color: var(--quiet);
	}
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		align-content: center;
		gap: 0 16px;
		width: 100%;
		min-height: 54px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.value {
		max-width: 180px;
		font-size: 19px;
		font-weight: 500;
		text-align: right;
		overflow-wrap: anywhere;
	}
	.age {
		grid-column: 2;
		color: var(--quiet);
		font-size: 15px;
		text-align: right;
	}
	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 4px 20px;
		margin: 0 0 12px;
		padding: 12px 16px;
		border-radius: 12px;
		background: var(--raised);
		font-size: 15px;
	}
	dt {
		color: var(--quiet);
	}
	dd {
		text-align: right;
		overflow-wrap: anywhere;
		user-select: text;
	}
	.raw {
		--ink: var(--quiet);
		font-size: 15px;
	}
	ul {
		display: grid;
		gap: 12px;
		padding: 0 0 12px;
		list-style: none;
	}
	code {
		display: block;
		color: var(--old);
		font-size: 14px;
		overflow-wrap: anywhere;
		user-select: text;
	}

	@media (orientation: landscape) {
		.groups {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
	}
</style>
