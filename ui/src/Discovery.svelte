<script lang="ts">
	import type { CarState } from './bridge';
	import {
		command,
		found,
		freeTask,
		groups,
		nextTask,
		status,
		tasks,
		whyOff,
		type Task
	} from './logic/discovery';
	import Icon from './ui/Icon.svelte';
	import Sheet from './ui/Sheet.svelte';

	/** Discovery mode, temporary: finds out which value belongs to which switch. All decisions about the car are the phone's: `Discovery.kt`. */
	let { car, now, onclose }: { car: CarState | null; now: number; onclose: () => void } = $props();

	const mode = $derived(car?.discovery);
	const isLive = $derived(car?.link.phase === 'live');
	const item = $derived(mode?.on ? mode.item : undefined);
	const task = $derived(
		item && (tasks.find(({ id }) => id === item.id) ?? freeTask(item.title || 'Something else'))
	);
	const last = $derived(item?.results.at(-1));
	const next = $derived(mode && nextTask(item?.id, mode.ticks));
	const isTiming = $derived(item?.phase === 'timing');
	let free = $state('');
	/** What really happened, while it's being typed. */
	let other = $state<string | null>(null);

	const send = (action: string, json = '') => window.CarNative?.discovery(action, json);
	function choose(task: Task, wide = false) {
		other = null;
		send('choose', command(task, wide));
	}
	const words = { changed: 'Found', nothing: 'Nothing changed', skipped: 'Skipped' };
	const icons = { changed: 'square-check', nothing: 'help-circle', skipped: 'x' } as const;
</script>

<Sheet title="Discovery mode" back {onclose}>
	{#if !mode?.on}
		<section class="intro">
			<p>
				This finds out which value in the car belongs to which door, window, or switch. While it’s
				on, the app asks the car only about what you’re testing, so nothing else on the screens is
				live.
			</p>
			<p class="quiet">
				Park, stay in P, and switch the car on. Pick an item, wait for “Ready”, tap, and do it
				within two seconds. The phone buzzes when you can go on.
			</p>
			{#if whyOff(mode?.ended)}<p class="warn">{whyOff(mode?.ended)}</p>{/if}
			<button class="big" disabled={!isLive} onclick={() => send('start')}>
				{isLive ? 'Turn it on' : 'Waiting for the car'}
			</button>
		</section>
	{:else if mode.paused}
		<section class="stage" role="status">
			<Icon name="alert-triangle" size={56} />
			<p class="step">Paused</p>
			<p class="quiet">This works only while the car stands still. It goes on by itself then.</p>
		</section>
		<button class="second wide" onclick={() => send('stop')}>Turn it off</button>
	{:else if item && task}
		<section class="stage">
			<p class="quiet">
				{task.title}{task.steps.length > 1 && item.phase !== 'finished' && item.phase !== 'silent'
					? `, ${item.step + 1} of ${task.steps.length}`
					: ''}
			</p>
			{#if item.phase === 'finished'}
				<p class="step">
					{item.results.some((result) => result.changed) ? 'Found something' : 'Nothing changed'}
				</p>
			{:else if item.phase === 'silent'}
				<p class="step">No answer</p>
				<p>{status(item, now)}</p>
			{:else}
				<p class="step">{task.steps[item.step]}</p>
				{#if item.step === 0 && !isTiming && task.hint}<p>{task.hint}</p>{/if}
				{#if isTiming}
					<p class={['status', { count: (item.until ?? 0) > now }]} role="status">
						{status(item, now)}
					</p>
				{:else}
					<p class={['status', { ready: item.phase === 'ready' }]} role="status">
						{status(item, now)}
					</p>
				{/if}
			{/if}

			{#if isTiming}
				<p class={['result', { yes: item.changing }]}>
					{item.changing ? 'Something is changing' : 'Nothing changed yet'}
				</p>
			{:else if last}
				<div class={['result', { yes: last.changed }]}>
					<p>
						{item.phase === 'finished'
							? `“${task.steps[last.step]}”: ${found(last.changed).toLowerCase()}`
							: `Last step: ${found(last.changed).toLowerCase()}`}
					</p>
					{#each last.changes.slice(0, 3) as change (`${change.request} ${change.byte}`)}
						<p class="detail">
							{change.request}, byte {change.byte}: {change.from} → {change.to}{change.back
								? ', and back'
								: ''}
						</p>
					{/each}
					{#if last.changed > 3}<p class="detail">and {last.changed - 3} more</p>{/if}
				</div>
			{/if}
			{#if item.unanswered && item.phase !== 'silent'}
				<p class="quiet">
					{item.unanswered === 1 ? 'One question gets' : `${item.unanswered} questions get`} no answer.
				</p>
			{/if}
		</section>

		{#if item.phase === 'finished' || item.phase === 'silent'}
			{#if next}
				<button class="big" onclick={() => choose(next)}>Next: {next.title}</button>
			{:else}
				<button class="big" onclick={() => send('drop')}>That’s all of them</button>
			{/if}
		{:else}
			<button
				class={['big', { acts: isTiming }]}
				disabled={item.phase !== 'ready'}
				onclick={() => send('now')}
			>
				{isTiming ? 'Do it now' : 'Tap, then do it'}
			</button>
		{/if}
		<div class="more">
			<button class="second" onclick={() => choose(task, item.wide)}>Start over</button>
			{#if !item.wide}
				<button class="second" onclick={() => choose(task, true)}>Search everything</button>
			{/if}
			{#if item.phase !== 'finished'}
				<button class="second" onclick={() => send('skip')}>Skip</button>
			{/if}
			<button class="second" onclick={() => (other = '')}>Something else happened</button>
			<button class="second" onclick={() => send('drop')}>Back to the list</button>
		</div>
		{#if other !== null}
			<form
				onsubmit={(event) => {
					event.preventDefault();
					send('other', JSON.stringify({ text: other }));
					other = null;
				}}
			>
				<label for="other">What happened?</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input id="other" bind:value={other} maxlength="120" autocomplete="off" autofocus />
				<button class="second" disabled={!other.trim()}>Note it</button>
			</form>
		{/if}
	{:else}
		<button class="second wide" onclick={() => send('stop')}>Turn it off</button>
		{#if next}
			<button class="big" onclick={() => choose(next)}>Next: {next.title}</button>
		{/if}
	{/if}

	{#if !item && !mode?.paused}
		<div class="columns">
			{#each groups as group (group.title)}
				<section class="group">
					<h3>{group.title}</h3>
					{#each group.tasks as task (task.id)}
						{const tick = $derived(mode?.ticks[task.id])}
						<button class="row marked" disabled={!mode?.on} onclick={() => choose(task)}>
							<Icon name={tick ? icons[tick] : 'square'} />
							<span class="title">
								{task.title}
								{#if tick}<small>{words[tick]}</small>
								{:else if mode?.on && !mode.known.includes(task.id)}<small>
										Searches widely, so it takes longer
									</small>{/if}
							</span>
						</button>
					{/each}
				</section>
			{/each}
			<section class="group">
				<h3>Something that’s not on the list</h3>
				<form
					onsubmit={(event) => {
						event.preventDefault();
						choose(freeTask(free.trim()), true);
						free = '';
					}}
				>
					<label for="free">What will you do?</label>
					<input id="free" bind:value={free} maxlength="120" autocomplete="off" />
					<button class="second" disabled={!mode?.on || !free.trim()}>Test it</button>
				</form>
				{#if mode && Object.keys(mode.ticks).length}
					<button class="second wide" onclick={() => send('reset')}>Clear the ticks</button>
				{/if}
			</section>
		</div>
	{/if}
</Sheet>

<style>
	.intro {
		display: grid;
		gap: 14px;
		padding: 4px 0 16px;
	}
	.quiet,
	small {
		color: var(--quiet);
	}
	.stage {
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 12px;
		min-height: 340px;
		padding: 16px 0;
		text-align: center;
	}
	.step {
		font-size: 34px;
		font-weight: 600;
		line-height: 1.15;
		text-wrap: balance;
	}
	.status {
		min-height: 64px;
		color: var(--quiet);
		font-size: 21px;
		text-wrap: balance;
	}
	.ready {
		color: var(--charge);
		font-size: 34px;
		font-weight: 600;
	}
	.count {
		color: var(--ink);
		font-size: 64px;
		font-weight: 600;
		line-height: 1;
	}
	.result {
		color: var(--quiet);
	}
	.result.yes {
		color: var(--charge);
	}
	.detail {
		color: var(--quiet);
		font-size: 15px;
		overflow-wrap: anywhere;
	}
	/* For gloves, and for a glance. */
	.big {
		width: 100%;
		min-height: 104px;
		margin: 8px 0;
		border-radius: 18px;
		font-size: 24px;
	}
	.big:disabled {
		background: var(--line);
		color: var(--old);
	}
	.big.acts {
		background: var(--charge);
		color: var(--page);
	}
	.more {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		padding: 12px 0;
	}
	.second {
		flex: 1 0 auto;
		min-height: 64px;
		background: var(--line);
		color: var(--ink);
	}
	.second:disabled {
		color: var(--old);
	}
	.wide {
		width: 100%;
	}
	h3 {
		padding: 24px 0 8px;
		color: var(--quiet);
		font-size: 15px;
	}
	.row {
		--icon-top: calc(50% - 11px);
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 68px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.row:disabled {
		color: var(--quiet);
	}
	small {
		display: block;
		font-size: 15px;
	}
	form {
		display: grid;
		gap: 10px;
		padding: 8px 0 12px;
	}
	input {
		min-height: 60px;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--raised);
		color: var(--ink);
		font: inherit;
		user-select: text;
	}

	@media (orientation: landscape) {
		.columns {
			columns: 2;
			column-gap: 40px;
		}
		.row {
			break-inside: avoid;
		}
		.stage {
			min-height: 190px;
		}
		.big {
			min-height: 84px;
		}
	}
</style>
