<script lang="ts">
	import { acknowledgements, unwrapped } from './logic/acknowledgements';
	import More from './ui/More.svelte';
	import Sheet from './ui/Sheet.svelte';

	let { onclose }: { onclose: () => void } = $props();
	/** The one whose license is out. */
	let opened = $state<string | null>(null);
	/** Fixed, or unfolding a license would move others across. */
	const columns = [acknowledgements.slice(0, 2), acknowledgements.slice(2)];
</script>

<Sheet title="Acknowledgements" back {onclose}>
	<p class="intro">
		The app stands on the work of many people, who let everyone use it. Thank you!
	</p>
	<div class="columns">
		{#each columns as column, i (i)}<div>
				{#each column as { title, credits } (title)}
					<section>
						<h3>{title}</h3>
						<ul>
							{#each credits as { name, by, note, license, links, text } (name)}
								<li>
									<h4>{name}</h4>
									<p>{by}</p>
									{#if note}<p class="quiet">{note}</p>{/if}
									{#each links as link (link)}
										<button
											class="link"
											onclick={() => window.CarNative?.openLink(`https://${link}`)}
										>
											{link}
										</button>
									{/each}
									{#if license && text}
										<More
											label={license}
											open={opened === name}
											onclick={() => (opened = opened === name ? null : name)}
										/>
										{#if opened === name}<p class="text">{unwrapped(text)}</p>{/if}
									{:else if license}
										<p class="quiet license">{license}</p>
									{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/each}
			</div>{/each}
	</div>
</Sheet>

<style>
	.intro {
		padding: 4px 0 10px;
		font-size: 19px;
	}
	section {
		padding-top: 20px;
	}
	h3 {
		padding-bottom: 10px;
		color: var(--quiet);
		font-size: 15px;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	.license {
		padding: 4px 0 14px;
	}
	h4 {
		margin: 0;
		font-size: 19px;
		font-weight: 500;
	}
	.quiet {
		color: var(--quiet);
		font-size: 15px;
	}
	.text {
		overflow-wrap: anywhere;
		user-select: text;
	}
	li :global(button) {
		min-height: 48px;
		border-top: 0;
		color: var(--quiet);
		font-size: 15px;
	}
	li .link {
		display: block;
		width: 100%;
		padding: 6px 0;
		border-radius: 0;
		background: none;
		color: var(--use);
		font-weight: 400;
		text-align: left;
		overflow-wrap: anywhere;
	}
	.text {
		margin-bottom: 14px;
		padding: 14px 16px;
		border-radius: 12px;
		background: var(--raised);
		color: var(--quiet);
		font-size: 13px;
		white-space: pre-line;
	}

	@media (orientation: landscape) {
		.columns {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
	}
</style>
