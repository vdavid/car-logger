<script lang="ts">
	import type { CarState, Crm } from './bridge';
	import type { ModelCredit } from './car/scene';
	import * as format from './logic/format';
	import { autoStartLine, locationLine, screenFor } from './logic/screen';
	import Switch from './Switch.svelte';
	import Sheet from './ui/Sheet.svelte';

	interface Props {
		car: CarState | null;
		/** Null when no CRM is connected, and then the settings don't mention one. */
		crm: Crm | null;
		now: number;
		/** On the road, the buttons that ask for something are gone. */
		driving: boolean;
		credit: ModelCredit | null;
		onsoftware: () => void;
		onclose: () => void;
	}
	let { car, crm, now, driving, credit, onsoftware, onclose }: Props = $props();

	const native = window.CarNative;
	const phase = $derived(car?.link.phase);
	const upload = $derived(car ? format.upload(car.upload, now) : null);
	const autoStart = $derived(autoStartLine(car?.autoStart));
	const location = $derived(locationLine(car?.location));
	const canStop = $derived(phase && phase !== 'stopped' && phase !== 'no-permission');
</script>

<Sheet title="Settings" {onclose}>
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
					<h3>Starting by itself</h3>
					<p>{autoStart.text}</p>
				</div>
				{#if autoStart.fix && !driving}
					<button class="second" onclick={() => native?.fixAutoStart()}>{autoStart.fix}</button>
				{/if}
			</section>

			<section>
				<div class="words">
					<h3>Parking spot</h3>
					<p>{location.text}</p>
				</div>
				{#if location.fix && !driving}
					<button class="second" onclick={() => native?.fixLocation()}>{location.fix}</button>
				{/if}
			</section>

			{#if crm}
				<section>
					<div class="words">
						<h3>Maintenance and costs</h3>
						<p>
							{crm.fetchedAt === undefined
								? 'Nothing from the CRM yet'
								: `Updated from the CRM ${format.ago(Math.max(0, now - crm.fetchedAt))}`}
						</p>
						{#if crm.problem}<p class="quiet">{crm.problem}</p>{/if}
					</div>
				</section>
			{/if}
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
						? 'Something went wrong. The next try is on your next drive.'
						: 'Listens for a moment now and then while the car is on'}
					on={car.settings.learnDoors}
					onchange={(on) => native?.saveSetting('learnDoors', on)}
				/>
			{/if}
			{#if car && crm}
				{const blocked = $derived(car.settings.iconDot && car.canShowDot === false)}
				<Switch
					label="Dot on the app’s icon"
					note={blocked
						? 'This needs notifications with dots, and the phone doesn’t allow them for this app.'
						: 'When maintenance is overdue'}
					on={car.settings.iconDot}
					onchange={(on) => native?.saveSetting('iconDot', on)}
				/>
				{#if blocked && !driving}
					<button class="second fix" onclick={() => native?.fixIconDot()}>Allow it</button>
				{/if}
			{/if}
			{#if !driving}
				<button class="row" onclick={() => native?.openLog()}>
					Text log
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
						<path d="M9 5l7 7-7 7" />
					</svg>
				</button>
			{/if}
			{#if car}
				<button class="row" disabled={driving} onclick={onsoftware}>
					Software
					<span class="version">{car.app.version}</span>
					{#if !driving}
						<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
							<path d="M9 5l7 7-7 7" />
						</svg>
					{/if}
				</button>
			{/if}
		</div>

		<div class="about">
			<p>
				The app only reads the car, and changes nothing in it. Dimmed values are old, and what the
				car doesn’t share isn’t shown. A door the app knows nothing about looks closed on the 3D
				car. The energy view is simplified: a part of the engine’s power always goes through the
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
</Sheet>

<style>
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
	/* Belongs to the switch above it. */
	.fix {
		margin: 0 0 14px;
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
	.version {
		margin-left: auto;
		color: var(--quiet);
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
