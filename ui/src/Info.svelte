<script lang="ts">
	import type { ModelCredit } from './car/scene';

	interface Props {
		credit: ModelCredit | null;
		uploadError?: string;
		/** Missing on the road, and when there's nothing to stop. */
		onstop?: () => void;
		onclose: () => void;
	}
	let { credit, uploadError, onstop, onclose }: Props = $props();
</script>

<dialog {@attach (dialog) => dialog.showModal()} {onclose}>
	<h2>About</h2>
	<p>
		I read the car through its “OBDII” adapter and change nothing in it. Readings stay on the phone
		until the NAS has them.
	</p>
	<p class="quiet">
		Dimmed values are old, and say how old. A dash means a value stopped coming. A door the car
		hasn’t told me about looks closed on the 3D car.
	</p>
	{#if uploadError}<p class="quiet">Last upload problem: {uploadError}</p>{/if}
	{#if credit}
		<p class="quiet credit">
			3D model: “{credit.title}” by {credit.author}, {credit.license}. Changes: {credit.changes}.
			{credit.source}
		</p>
	{/if}
	<form method="dialog">
		{#if onstop}
			<button class="second" onclick={onstop}>Stop logging</button>
		{/if}
		<button>Close</button>
	</form>
</dialog>

<style>
	dialog {
		width: min(100%, 560px);
		max-width: 100%;
		max-height: 100%;
		margin: auto auto 0;
		padding: 24px 20px max(20px, env(safe-area-inset-bottom));
		border: 0;
		border-radius: 18px 18px 0 0;
		background: var(--raised);
		color: var(--ink);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.6);
	}
	h2 {
		font-size: 24px;
		font-weight: 600;
	}
	p {
		margin-top: 12px;
	}
	.quiet {
		color: var(--quiet);
	}
	.credit {
		overflow-wrap: anywhere;
		user-select: text;
	}
	form {
		display: flex;
		gap: 12px;
		margin-top: 24px;
	}
	form button {
		flex: 1;
	}
	.second {
		background: var(--line);
		color: var(--ink);
	}
</style>
