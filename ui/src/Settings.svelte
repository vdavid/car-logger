<script lang="ts">
	import type { CarState, Crm } from './bridge';
	import * as format from './logic/format';
	import { autoStartLine, locationLine, screenFor } from './logic/screen';
	import AdapterField from './AdapterField.svelte';
	import Reconnect from './ui/Reconnect.svelte';
	import Switch from './Switch.svelte';
	import Icon from './ui/Icon.svelte';
	import Sheet from './ui/Sheet.svelte';

	interface Props {
		car: CarState | null;
		/** Null when no CRM is connected, and then the settings don't mention one. */
		crm: Crm | null;
		now: number;
		/** On the road, the buttons that ask for something are gone. */
		driving: boolean;
		onsoftware: () => void;
		ondiscovery: () => void;
		onacknowledgements: () => void;
		onclose: () => void;
	}
	let { car, crm, now, driving, onsoftware, ondiscovery, onacknowledgements, onclose }: Props =
		$props();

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
			<section class="marked">
				<Icon name="bluetooth" />
				<div class="words">
					<h3>Car</h3>
					<p>{screenFor(phase, driving).status}</p>
					{#if car?.link.detail}<p class="quiet">{car.link.detail}</p>{/if}
				</div>
				<div class="buttons">
					<!-- On the road too, while nothing comes in: a car that was lost there looks like driving for some minutes. -->
					{#if phase && !(driving && phase === 'live')}<Reconnect link={car?.link} quiet />{/if}
					{#if canStop && !driving}
						<button class="second" onclick={() => native?.disconnect()}>Stop logging</button>
					{/if}
				</div>
			</section>

			{#if car && !driving}
				<AdapterField
					name={car.settings.adapterName}
					paired={car.pairedDevices}
					onchange={(name) => native?.saveAdapterName(name)}
				/>
			{/if}

			<section class="marked">
				<Icon name="cloud-up" />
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

			<section class="marked">
				<Icon name="power" />
				<div class="words">
					<h3>Starting by itself</h3>
					<p>{autoStart.text}</p>
				</div>
				{#if autoStart.fix && !driving}
					<button class="second" onclick={() => native?.fixAutoStart()}>{autoStart.fix}</button>
				{/if}
			</section>

			<section class="marked">
				<Icon name="map-pin" />
				<div class="words">
					<h3>Parking spot</h3>
					<p>{location.text}</p>
				</div>
				{#if location.fix && !driving}
					<button class="second" onclick={() => native?.fixLocation()}>{location.fix}</button>
				{/if}
			</section>

			{#if crm}
				<section class="marked">
					<Icon name="tool" />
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
					icon="sun"
					note="While the car is on"
					on={car.settings.keepScreenOn}
					onchange={(on) => native?.saveSetting('keepScreenOn', on)}
				/>
				<Switch
					label="Listen to the car"
					icon="ear"
					note={car.settings.learnDoors && car.learningPaused
						? 'Something went wrong. It tries again on your next drive, or when you switch this off and on.'
						: 'For road signs, doors, and gears. It sends nothing.'}
					on={car.settings.learnDoors}
					onchange={(on) => native?.saveSetting('learnDoors', on)}
				/>
			{/if}
			{#if car && crm}
				{const blocked = $derived(car.settings.iconDot && car.canShowDot === false)}
				<Switch
					label="Dot on the app’s icon"
					icon="bell"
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
				<button class="row marked" onclick={() => native?.openLog()}>
					<Icon name="file-text" />
					Text log
					<Icon name="chevron-right" />
				</button>
			{/if}
			{#if car && !driving}
				<button class="row marked" onclick={ondiscovery}>
					<Icon name="list-check" />
					Discovery mode
					<Icon name="chevron-right" />
				</button>
			{/if}
			{#if car}
				<button class="row marked" disabled={driving} onclick={onsoftware}>
					<Icon name="versions" />
					Software
					<span class="version">{car.app.version}</span>
					{#if !driving}<Icon name="chevron-right" />{/if}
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
		{#if !driving}
			<div>
				<button class="row marked last" onclick={onacknowledgements}>
					<Icon name="heart-handshake" />
					Acknowledgements
					<Icon name="chevron-right" />
				</button>
			</div>
		{/if}
	</div>
</Sheet>

<style>
	h3 {
		margin: 0;
		color: var(--quiet);
		font-size: 15px;
		font-weight: 400;
	}
	section {
		--icon-top: calc(50% - 11px);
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
	.buttons {
		display: grid;
		flex: none;
		gap: 8px;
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
		--icon-top: calc(50% - 11px);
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
	.last {
		color: var(--quiet);
	}
	.about {
		display: grid;
		align-content: start;
		gap: 10px;
		padding: 16px 0;
		border-top: 1px solid var(--line);
		color: var(--quiet);
		font-size: 15px;
	}

	@media (orientation: landscape) {
		.columns {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 40px;
		}
	}
</style>
