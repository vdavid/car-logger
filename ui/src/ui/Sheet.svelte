<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		title: string;
		/** Opened from another sheet, so it gets an arrow back to it. */
		back?: boolean;
		onclose: () => void;
		children: Snippet;
	}
	let { title, back = false, onclose, children }: Props = $props();
</script>

<!-- A page over the whole app. -->
<dialog {@attach (dialog) => dialog.showModal()} {onclose}>
	<header>
		<form method="dialog">
			{#if back}
				<button class="back" aria-label="Back"><Icon name="back" /></button>
			{:else}
				<button class="close" aria-label="Close">
					<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
						<path d="M5 5l14 14M19 5L5 19" />
					</svg>
				</button>
			{/if}
		</form>
		<h2>{title}</h2>
	</header>
	{@render children()}
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: 100%;
		height: 100%;
		max-height: 100%;
		margin: 0;
		padding: env(safe-area-inset-top) max(20px, env(safe-area-inset-right))
			max(20px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
		border: 0;
		background: var(--page);
		color: var(--ink);
		overflow: hidden auto;
	}
	header {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		min-height: 64px;
		background: var(--page);
	}
	h2 {
		font-size: 28px;
		font-weight: 600;
	}
	button {
		display: grid;
		place-items: center;
		width: 60px;
		height: 60px;
		padding: 0;
		background: none;
		color: var(--ink);
	}
	.back {
		margin-left: -20px;
	}
	form:has(.close) {
		order: 1;
		margin: 0 -16px 0 auto;
	}
	svg {
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
