<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import Acknowledgements from './Acknowledgements.svelte';
	import CarView from './car/CarView.svelte';
	import type { Anchor } from './car/labels';
	import { detailed } from './car/detailed';
	import { Live } from './live.svelte';
	import { openness } from './logic/doors';
	import { pictureOf } from './logic/energy';
	import { hasInside } from './logic/inside';
	import { choose, screenNames, type ScreenName } from './logic/navigate';
	import { partNotes } from './logic/parts';
	import type { IconName } from './logic/icons';
	import { readHistory } from './logic/history';
	import BlocksPage from './history/BlocksPage.svelte';
	import FaultsPage from './history/FaultsPage.svelte';
	import TwelvePage from './history/TwelvePage.svelte';
	import HealthPage from './health/HealthPage.svelte';
	import Discovery from './Discovery.svelte';
	import { closesAbove } from './logic/discovery';
	import Readings from './Readings.svelte';
	import { isHealth, type Health, type Past } from './history/past';
	import { readHealth } from './logic/health';
	import Car from './screens/Car.svelte';
	import Drive from './screens/Drive.svelte';
	import Energy from './screens/Energy.svelte';
	import Service from './screens/Service.svelte';
	import Trips from './screens/Trips.svelte';
	import Settings from './Settings.svelte';
	import Software from './Software.svelte';
	import Costs from './Costs.svelte';
	import Guides from './guide/Guides.svelte';
	import type { Picture } from './logic/guide';
	import { readProgress } from './logic/progress';
	import { showing, type Page } from './logic/showing';
	import Icon from './ui/Icon.svelte';
	import Modes from './ui/Modes.svelte';

	const live = new Live();
	/** Discovery mode, the Software page, and the acknowledgements lie over the settings, so closing them shows those again. */
	let settings = $state<'closed' | 'open' | 'software' | 'acknowledgements' | 'discovery'>(
		'closed'
	);
	/** The trip whose details are open. */
	let trip = $state<string | null>(null);
	/** All readings lies over Service. */
	let readings = $state(false);
	/** What's open of the pages behind Service's battery and fault code rows. */
	let past = $state<Past | null>(null);
	/** The Health page that it was opened from, which comes back when it closes. */
	let under = $state<Health | null>(null);
	function closePast() {
		past = under;
		under = null;
	}
	/** Nothing of it. */
	function leavePast() {
		past = under = null;
	}
	/** The currency of the cost per km that's taken apart, in a page over Trips. */
	let costs = $state<string | null>(null);
	/** The maintenance item whose page is open, over Service. */
	let task = $state<string | null>(null);
	let guides = $state<{ back(): void }>();
	/** The open step of a guide. The 3D car is in there meanwhile. */
	let picture = $state.raw<Picture>();
	/** Car shows its inside. It always opens on the outside. */
	let inside = $state(false);
	/** Energy shows only what turns. It stays that way until a tap changes it. */
	let alone = $state(false);
	let view = $state<{ host(slot: HTMLElement): () => void }>();

	/** For stills: `&task=oil change` opens that page, once the CRM's copy is there. */
	let dev = $state<string | null>(null);
	$effect(() => {
		if (dev && live.records) {
			task = dev;
			dev = null;
		}
	});

	onMount(() => {
		window.car = {
			receive: (state) => live.receive(state),
			receiveTrips: (trips) => (live.summaries = trips),
			receiveCrm: (crm) => (live.crm = crm),
			receiveAttention: (attention) => (live.attention = attention),
			openService() {
				settings = 'closed';
				readings = false;
				leavePast();
				costs = null;
				task = null;
				open('service');
			},
			receiveProgress: (progress) => (live.progress = readProgress(progress)),
			receiveHistory: (history) => (live.history = readHistory(history)),
			receiveHealth: (health) => (live.health = readHealth(health)),
			receiveSignalInfo: (info) => (live.info = info),
			back() {
				// A name that's still being typed counts.
				if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
				if (settings === 'open') settings = 'closed';
				else if (settings !== 'closed') settings = 'open';
				else if (guides) guides.back();
				else if (readings) readings = false;
				else if (past) closePast();
				else if (costs !== null) costs = null;
				else trip = null;
			}
		};
		if (import.meta.env.DEV) {
			const wanted = new URLSearchParams(location.search).get('screen') as ScreenName;
			if (screenNames.includes(wanted)) live.nav = choose(wanted, Infinity);
			dev = new URLSearchParams(location.search).get('task');
			alone = new URLSearchParams(location.search).has('drivetrain');
			past = new URLSearchParams(location.search).get('past') as Past | null;
		}
		window.CarNative?.ready();
		const timer = setInterval(() => live.tick(), 1000);
		return () => clearInterval(timer);
	});

	const screen = $derived(live.nav.screen);
	const canLookInside = $derived(live.phase === 'live' && !live.driving && hasInside(live.has));
	const awake = $derived(
		// Whoever's under the car can't unlock the phone.
		!!picture ||
			// A locked phone would end Discovery mode in the middle of a step.
			settings === 'discovery' ||
			((live.phase === 'live' || live.driving) && live.car?.settings.keepScreenOn !== false)
	);
	const detailsOpen = $derived(
		settings !== 'closed' ||
			task !== null ||
			readings ||
			past !== null ||
			costs !== null ||
			(screen === 'trips' && trip !== null)
	);
	$effect(() => window.CarNative?.setKeepScreenOn(awake));
	$effect(() => window.CarNative?.settingsOpen(detailsOpen));
	/** The page that lies over the screen, if there is one. */
	const page = $derived.by((): Page | undefined => {
		if (settings === 'closed' && (past === 'blocks' || past === 'twelve')) return past;
		return detailsOpen ? 'other' : undefined;
	});
	/** A string, so it goes out only when something changed. */
	const wishes = $derived(JSON.stringify(showing(screen, inside, page, alone && detailed)));
	$effect(() => window.CarNative?.showing(wishes));
	const historyOpen = $derived(past !== null);
	$effect(() => {
		if (!historyOpen) return;
		window.CarNative?.historyOpen(true);
		return () => window.CarNative?.historyOpen(false);
	});
	/** Service has its result in a row. */
	const healthOpen = $derived(screen === 'service' && !live.driving);
	$effect(() => {
		if (!healthOpen) return;
		window.CarNative?.healthOpen(true);
		return () => window.CarNative?.healthOpen(false);
	});
	const discovering = $derived(settings === 'discovery');
	$effect(() => {
		if (!discovering) return;
		window.CarNative?.discovery('open', '');
		return () => window.CarNative?.discovery('close', '');
	});
	// Trying the gears in a standing car looks like driving. Discovery mode pauses by itself when the car rolls.
	const tooFast = $derived(
		live.driving && (live.get('speed_kmh') as { num?: number }).num! > closesAbove
	);
	$effect(() => {
		if (tooFast && untrack(() => discovering)) settings = 'closed';
	});
	// Setting off brings the speed back without a tap.
	$effect(() => {
		if (live.driving) {
			if (!untrack(() => discovering)) settings = 'closed';
			readings = false;
			leavePast();
			costs = null;
			task = null;
		}
	});
	$effect(() => {
		if (screen !== 'service') task = null;
	});
	$effect(() => {
		if (screen !== 'car' || !canLookInside) inside = false;
	});

	const names: Record<ScreenName, string> = {
		drive: 'Drive',
		car: 'Car',
		energy: 'Energy',
		trips: 'Trips',
		service: 'Service'
	};
	const icons: Record<ScreenName, IconName> = {
		drive: 'steering-wheel',
		car: 'car',
		energy: 'bolt',
		trips: 'route',
		service: 'tool'
	};
	function open(name: ScreenName) {
		trip = null;
		live.choose(name);
	}

	/** The 3D car keeps its pose while a screen without it is open. */
	let pose = $state<'drive' | 'car' | 'cabin' | 'energy' | 'guide'>('car');
	$effect.pre(() => {
		if (picture) pose = 'guide';
		else if (screen === 'car') pose = inside && canLookInside ? 'cabin' : 'car';
		else if (screen === 'drive' || screen === 'energy') pose = screen;
		else if (pose === 'guide') pose = 'car';
	});
	const share = (key: string) => {
		const reading = live.get(key);
		return reading.kind === 'missing' || reading.num === undefined ? undefined : reading.num / 100;
	};
	const energy = $derived({
		...pictureOf(live.energy.state),
		// Rounded, so noise doesn't redraw the picture.
		kw: Math.round(live.power.kw ?? 0),
		charge: share('hv_soc_pct'),
		fuel: share('fuel_pct')
	});
	/** On the road, the light under the car says who's working. */
	const floors = { fuel: '#8a5a1c', out: '#2f62a0', in: '#1f7f5f', quiet: undefined };
	const floor = $derived(screen === 'drive' ? floors[live.power.tone] : undefined);

	/**
	 * Where the wheels, doors, windows, seats, and Energy's parts are in the picture, in pixels. `text` is the place's name:
	 * `wheel-fl`, `door-fl`, `window-fl`, `tailgate`, `hood`, `seat-driver`, `Motor`. Without them, the same facts are under
	 * the picture.
	 */
	let places = $state.raw<Anchor[]>([]);
</script>

<!-- The credit of its model is in the acknowledgements. -->
<CarView
	bind:this={view}
	{pose}
	state={live.life}
	road={live.road}
	far={live.view.view === 'road'}
	notes={partNotes(live.get)}
	onplaces={(anchors) => (places = anchors)}
	{energy}
	drivetrain={live.drivetrain}
	bind:alone
	guide={picture}
	{floor}
	driving={live.driving}
	doors={openness(live.car, live.now)}
/>

<div class="app">
	<header>
		<!-- The settings have the whole story, and Reconnect. -->
		<button class={['status', { live: live.flowing }]} onclick={() => (settings = 'open')}>
			{live.words.status}
		</button>
		<Modes modes={live.modes} />
		<button class="cog" aria-label="Settings" onclick={() => (settings = 'open')}>
			<Icon name="settings" size={26} />
		</button>
	</header>

	<main>
		{#if screen === 'drive'}
			<Drive {live} host={view?.host} />
		{:else if screen === 'car'}
			<Car
				{live}
				host={view?.host}
				{places}
				{canLookInside}
				bind:inside
				ontrip={(id) => {
					open('trips');
					trip = id;
				}}
			/>
		{:else if screen === 'energy'}
			<Energy {live} host={view?.host} {places} bind:alone />
		{:else if screen === 'trips'}
			<Trips {live} bind:opened={trip} oncosts={(currency) => (costs = currency)} />
		{:else}
			<Service
				{live}
				onreadings={() => (readings = true)}
				ontask={(id) => (task = id)}
				onpast={(page) => (past = page)}
			/>
		{/if}
	</main>

	<nav>
		{#each screenNames as name (name)}
			<button aria-current={screen === name ? 'page' : undefined} onclick={() => open(name)}>
				<Icon name={icons[name]} size={26} />
				{names[name]}
				{#if name === 'service' && (live.troubles.length || live.attention.dots.length)}<i></i>{/if}
			</button>
		{/each}
	</nav>
</div>

{#if costs !== null && live.records}
	<Costs
		car={live.records}
		crm={live.crm}
		now={live.now}
		currency={costs}
		onclose={() => (costs = null)}
	/>
{/if}
{#if task !== null}
	{#key task}
		<Guides
			bind:this={guides}
			bind:picture
			{live}
			id={task}
			host={view?.host}
			onclose={() => (task = null)}
		/>
	{/key}
{/if}
{#if readings}<Readings {live} onclose={() => (readings = false)} />{/if}
{#if isHealth(past)}
	<HealthPage
		{live}
		first={past === 'egr' ? 'egr' : undefined}
		onpast={(page) => {
			under = 'health';
			past = page;
		}}
		onclose={closePast}
	/>
{/if}
{#if past === 'blocks'}<BlocksPage {live} onclose={closePast} />{/if}
{#if past === 'faults'}<FaultsPage {live} onclose={closePast} />{/if}
{#if past === 'twelve'}<TwelvePage {live} onclose={closePast} />{/if}
{#if settings !== 'closed'}
	<Settings
		car={live.car}
		crm={live.crm}
		now={live.now}
		driving={live.driving}
		onsoftware={() => (settings = 'software')}
		ondiscovery={() => (settings = 'discovery')}
		onacknowledgements={() => (settings = 'acknowledgements')}
		onclose={() => (settings = 'closed')}
	/>
{/if}
{#if settings === 'software' && live.car}
	<Software app={live.car.app} onclose={() => (settings = 'open')} />
{/if}
{#if discovering}
	<Discovery car={live.car} now={live.now} onclose={() => (settings = 'open')} />
{/if}
{#if settings === 'acknowledgements'}
	<Acknowledgements onclose={() => (settings = 'open')} />
{/if}

<style>
	.app {
		--gap: 20px;
		display: grid;
		height: 100%;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
		grid-template: 'top' auto 'main' minmax(0, 1fr) 'nav' auto / minmax(0, 1fr);
	}
	header {
		grid-area: top;
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 56px;
		padding: 0 var(--gap);
	}
	main {
		grid-area: main;
		padding: 0 var(--gap);
		overflow: hidden auto;
	}
	.status {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 48px;
		padding: 0;
		background: none;
		color: var(--quiet);
		font-weight: inherit;
		pointer-events: auto;
	}
	.status::before {
		width: 9px;
		height: 9px;
		border: 2px solid var(--quiet);
		border-radius: 50%;
		content: '';
	}
	.status.live::before {
		border-color: var(--charge);
		background: var(--charge);
	}
	.cog {
		display: grid;
		place-items: center;
		width: 56px;
		height: 56px;
		margin-right: -15px;
		padding: 0;
		background: none;
		color: var(--quiet);
	}

	nav {
		grid-area: nav;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		border-top: 1px solid var(--line);
	}
	nav button {
		position: relative;
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 4px;
		min-height: 76px;
		padding: 0;
		border-radius: 0;
		background: none;
		color: var(--quiet);
		font-size: 14px;
		font-weight: 500;
	}
	nav button[aria-current] {
		color: var(--ink);
	}
	nav i {
		position: absolute;
		top: 14px;
		left: calc(50% + 12px);
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--warn);
	}

	@media (orientation: landscape) {
		.app {
			--gap: 24px;
			grid-template: 'nav top' auto 'nav main' minmax(0, 1fr) / 88px minmax(0, 1fr);
		}
		header {
			min-height: 48px;
			/* The picture reaches up beside it. */
			z-index: 1;
			pointer-events: none;
		}
		.cog {
			height: 48px;
			min-height: 48px;
			pointer-events: auto;
		}
		main {
			overflow: visible;
		}
		nav {
			grid-auto-flow: row;
			grid-auto-rows: 1fr;
			border-top: 0;
			border-right: 1px solid var(--line);
		}
		nav button {
			min-height: 0;
		}
	}
</style>
