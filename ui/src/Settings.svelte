<script lang="ts">
	import type { CarState } from './bridge';
	import type { ModelCredit } from './car/scene';
	import * as format from './logic/format';
	import { autoStartLine, screenFor } from './logic/screen';
	import Switch from './Switch.svelte';

	interface Props {
		car: CarState | null;
		now: number;
		/** On the road, the buttons that ask for something are gone. */
		driving: boolean;
		credit: ModelCredit | null;
		onclose: () => void;
	}
	let { car, now, driving, credit, onclose }: Props = $props();

	const native = window.CarNative;
	const phase = $derived(car?.link.phase);
	const upload = $derived(car ? format.upload(car.upload, now) : null);
	const autoStart = $derived(autoStartLine(car?.autoStart));
	const canStop = $derived(phase && phase !== 'stopped' && phase !== 'no-permission');
</script>

<dialog {@attach (dialog) => dialog.showModal()} {onclose}>
	<header>
		<h2>Settings</h2>
		<form method="dialog">
			<button class="close" aria-label="Close">
				<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
					<path d="M5 5l14 14M19 5L5 19" />
				</svg>
			</button>
		</form>
	</header>

	<div class="columns">
		<div>
			<section>
				<div class="words">
					<h3>Car</h3>
					<p>{screenFor(phase, driving).status}</p>
					{#if car?.link.detail}<p class="quiet">{car.link.detail}</p>{/if}
				</div>
				{#if canStop && !driving}
					<button class="second" onclick={() => native?.disconnect()}>Stop logging</button>
				{/if}
			</section>

			<section>
				<div class="words">
					<h3>Upload</h3>
					<p>{car?.upload.sending ? 'Sending now' : (upload?.main ?? format.dash)}</p>
					{#if upload?.note}<p class="quiet">
							{upload.note[0].toUpperCase() + upload.note.slice(1)}
						</p>{/if}
					{#if car?.upload.error}<p class="quiet">{car.upload.error}</p>{/if}
				</div>
				{#if car?.upload.pending && !driving}
					<button class="second" disabled={car.upload.sending} onclick={() => native?.sendNow()}>
						Send now
					</button>
				{/if}
			</section>

			<section>
				<div class="words">
					<h3>Starting by myself</h3>
					<p>{autoStart.text}</p>
				</div>
				{#if autoStart.fix && !driving}
					<button class="second" onclick={() => native?.fixAutoStart()}>{autoStart.fix}</button>
				{/if}
			</section>
		</div>

		<div>
			{#if car}
				<Switch
					label="Keep the screen on"
					note="While the car is on"
					on={car.settings.keepScreenOn}
					onchange={(on) => native?.saveSetting('keepScreenOn', on)}
				/>
				<Switch
					label="Learning the door signals"
					note={car.settings.learnDoors && car.learningPaused
						? 'Something went wrong, so I’ll try again next time'
						: 'I listen for a moment now and then while the car is on'}
					on={car.settings.learnDoors}
					onchange={(on) => native?.saveSetting('learnDoors', on)}
				/>
			{/if}
			{#if !driving}
				<button class="row" onclick={() => native?.openLog()}>
					Text log
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
						<path d="M9 5l7 7-7 7" />
					</svg>
				</button>
			{/if}
		</div>

		<div class="about">
			{#if car}<p class="version">Version {car.app.version}, built {car.app.built}</p>{/if}
			<p>
				I only read the car, and change nothing in it. Dimmed values are old, and what the car
				doesn’t tell me isn’t shown. A door the car hasn’t told me about looks closed on the 3D car.
				The energy view is simplified: a part of the engine’s power always goes through the
				generator and the motor.
			</p>
		</div>
		<div class="credit">
			{#if credit}
				<p>
					3D model: “{credit.title}” by {credit.author}, {credit.license}. Changes: {credit.changes}.
					{credit.source}
				</p>
			{/if}
		</div>
	</div>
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
		justify-content: space-between;
		min-height: 64px;
		background: var(--page);
	}
	h2 {
		font-size: 28px;
		font-weight: 600;
	}
	h3 {
		margin: 0;
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
	svg {
		fill: none;
		stroke: currentcolor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.close {
		display: grid;
		place-items: center;
		width: 60px;
		height: 60px;
		margin-right: -16px;
		padding: 0;
		background: none;
		color: var(--ink);
	}
	section {
		display: flex;
		align-items: center;
		gap: 20px;
		min-height: 64px;
		padding: 12px 0;
		border-top: 1px solid var(--line);
	}
	.words {
		flex: 1;
		min-width: 0;
	}
	.quiet {
		color: var(--quiet);
		font-size: 15px;
	}
	.second {
		flex: none;
		background: var(--line);
		color: var(--ink);
	}
	.second:disabled {
		color: var(--old);
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		min-height: 64px;
		padding: 0;
		border-top: 1px solid var(--line);
		border-radius: 0;
		background: none;
		color: var(--ink);
		font-weight: 400;
	}
	.row svg {
		stroke: var(--quiet);
	}
	.about {
		display: grid;
		align-content: start;
		gap: 10px;
		padding: 16px 0 0;
		border-top: 1px solid var(--line);
		color: var(--quiet);
		font-size: 15px;
	}
	.version {
		color: var(--ink);
		font-size: 17px;
		user-select: text;
	}
	.credit {
		padding-top: 10px;
		color: var(--quiet);
		font-size: 15px;
		overflow-wrap: anywhere;
		user-select: text;
	}

	@media (orientation: landscape) {
		.columns {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
		.credit {
			padding-top: 16px;
			border-top: 1px solid var(--line);
		}
	}
</style>
