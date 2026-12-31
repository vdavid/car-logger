/** The contract with the Android half: docs/architecture.md, "UI bridge". */

export type Phase =
	| 'no-permission'
	| 'bluetooth-off'
	| 'not-paired'
	| 'connecting'
	/** The adapter answers, and the car is off. */
	| 'adapter-only'
	/** By the adapter's voltage the car is on, and nothing from it gets through. */
	| 'car-silent'
	| 'live'
	| 'stopped';

export type Tier = 'fast' | 'quick' | 'medium' | 'slow' | 'once';

export interface Signal {
	num?: number;
	text?: string;
	ts: number;
	tier: Tier;
	/** When the value last changed, if it did since the app started. Only while All readings is open. */
	changed?: number;
}

/** What a signal is, from the catalog. */
export interface SignalInfo {
	name: string;
	unit?: string;
	/** Where it lives in the car: `groups` in `logic/readings.ts`. */
	group: string;
	/** How it's asked for: `7E0 0105`, `750/2A 2130`, or `listen 620`. */
	request: string;
	/** A whole answer as hex, that nobody understands yet. */
	raw?: boolean;
}

/** Where the car is: somewhere within `radiusM` of it. Never leaves the phone. */
export interface Spot {
	lat: number;
	lon: number;
	radiusM: number;
}

/** `iconDot`: overdue maintenance may put a dot on the app's icon. */
export type Setting = 'keepScreenOn' | 'learnDoors' | 'iconDot';

export interface CarState {
	/** Milliseconds, the phone's clock. */
	now: number;
	/** `reconnecting`: someone tapped Reconnect, and nothing came of it yet. */
	link: { phase: Phase; detail?: string; since: number; reconnecting?: true };
	signals: Record<string, Signal>;
	upload: { pending: number; lastSuccess?: number; error?: string; sending?: boolean };
	trip?: { id: string; startedAt: number; startKm?: number };
	/** `built` is a date, YYYY-MM-DD. */
	app: { version: string; built: string };
	settings: Record<Setting, boolean> & {
		/** What the adapter calls itself in Bluetooth. */
		adapterName: string;
	};
	/** The names of what's paired with the phone, only while the settings are open. */
	pairedDevices?: string[];
	/** Whether the app starts by itself in a vehicle. Missing until Android answered. */
	autoStart?: 'on' | 'off' | 'no-permission';
	/** Whether Android would show the dot that `iconDot` asks for. Missing until somebody looked. */
	canShowDot?: boolean;
	/** Listening for the door signals went wrong, so it's off until the next start, or until someone switches it on again. */
	learningPaused?: boolean;
	/** Missing while the car answers, and when nobody knows. The spot is missing without a good location. */
	parked?: { at: number; spot?: Spot };
	/** Only while Discovery mode's page is open. */
	discovery?: Discovery;
	/** What the engine burned, counted on the phone. Missing until the car has a source for it. */
	fuel?: FuelCount;
	/** Whether the app may note the spot: `not-always` is only while it's open. Missing until somebody looked. */
	location?: 'on' | 'not-always' | 'not-precise' | 'no-permission' | 'off';
}

/** Discovery mode, temporary: `Discovery.kt` decides, and the checklist is in `logic/discovery.ts`. */
export interface Discovery {
	on: boolean;
	/** The items that need no wide search. */
	known: string[];
	/** What came of the items so far, by id. */
	ticks: Record<string, 'changed' | 'nothing' | 'skipped'>;
	/** Why it went off. */
	ended?: 'left' | 'lost' | 'idle';
	/** The car moves, or nobody knows whether it does. */
	paused?: true;
	item?: DiscoveryItem;
}

export interface DiscoveryItem {
	id: string;
	/** What David typed, for one that isn't on the list. */
	title: string;
	/** From 0. The one that's next, or under way. */
	step: number;
	phase: 'waiting' | 'ready' | 'timing' | 'silent' | 'finished';
	/** It asks everything that a few computers ever answered. */
	wide: boolean;
	/** How many of `of` requests have answered in this phase. */
	answered: number;
	of: number;
	/** Requests that got left out, since the car doesn't answer them. */
	unanswered: number;
	/** What one round over all of them takes. */
	seconds: number;
	needsParking?: true;
	/** When the step's shortest time is over. Only while timing, like `changing`. */
	until?: number;
	changing?: boolean;
	results: { step: number; changed: number; unanswered: number; changes: DiscoveryChange[] }[];
}

/** One byte of an answer, in hex. `back`: it changed, and then was as before. */
export interface DiscoveryChange {
	request: string;
	byte: number;
	mask: string;
	from: string;
	to: string;
	back: boolean;
}

/**
 * Sums, so the page only ever subtracts and divides. Km and liters count only the stretches where the fuel was known, and
 * belong together. docs/specs/fuel-counter.md says how the phone gets them.
 */
export interface FuelCount {
	/** Compared with what went in at the pump, over at least two full tanks. Until then it's an estimate, and the page says so. */
	checked: boolean;
	/** Since the trip started. The km come from the speed, since the odometer counts whole ones. */
	trip?: { liters: number; km: number; /** Of the last addition. */ ts: number };
	/** Since the last refuel. `km` is the whole way, and `countedKm` what the liters are for. */
	tank?: { /** YYYY-MM-DD */ on: string; km: number; countedKm: number; liters: number };
}

/** `endedAt` is missing while it runs, the others when the phone couldn't tell. */
export interface TripSummary {
	id: string;
	startedAt: number;
	endedAt?: number;
	startKm?: number;
	endKm?: number;
	maxKmh?: number;
	/** Time with speed above zero, and how much of that had the engine at 0 rpm. */
	movingMs: number;
	electricMs: number;
	/** The counted liters, and the km they're for. */
	fuelL?: number;
	fuelKm?: number;
	/** The whole way by the same measure, so `fuelKm` can be a part of it. */
	drivenKm?: number;
	/** The counted liters after so many counted km: [1, 0.09], [2, 0.16], … */
	marks?: [km: number, liters: number][];
	/** When it started. */
	outsideC?: number;
	coolantStartC?: number;
	/** Km until the coolant was at 60 °C. Missing if it never was, or was from the start. */
	warmKm?: number;
	/** What went into the battery with the engine off and the car moving. */
	regenKwh?: number;
	socStart?: number;
	socEnd?: number;
}

/**
 * The phone's copy of what the owner's CRM knows about the car. Only arrives when that's set up. `car` is the CRM's answer as
 * it came: `logic/crm.ts` reads it, and nothing else does.
 */
export interface Crm {
	/** When the phone got `car`. Both are missing until the first good answer. */
	fetchedAt?: number;
	/** Plain words for why the last try failed. */
	problem?: string;
	car?: unknown;
}

/** What deserves a dot, and what got snoozed, by the maintenance items' IDs. The phone decides, for the app's icon too. */
export interface Attention {
	dots: string[];
	/** Until when, in milliseconds. */
	snoozed: Record<string, number>;
}

/**
 * The batteries and the fault codes, drive by drive: docs/architecture.md, "History". `logic/history.ts` reads it, and nothing else does, so what's in
 * a drive is only named there.
 */
export interface BatteryHistory {
	/** When the server's part is from. Missing without one, and then it's only what's still on the phone. */
	fetchedAt?: number;
	/** Plain words for why the last try to reach the server failed. */
	problem?: string;
	drives?: unknown;
	adapter?: unknown;
}

/**
 * What each drive says about the car's health: docs/architecture.md, "Health". `logic/health.ts` reads it, and nothing else does. `tests` are the self-tests' results that
 * the phone read itself, which may be newer than the server's part.
 */
export interface CarHealth {
	/** When the server's part is from. Missing until the first good answer. */
	fetchedAt?: number;
	/** Plain words for why the last try to reach the server failed. */
	problem?: string;
	drives?: unknown;
	tests?: unknown;
}

export interface CarNative {
	ready(): void;
	connect(): void;
	/** Starts over: a new Bluetooth connection, a reset adapter, and a question to the car. A second tap changes nothing. */
	reconnect(): void;
	disconnect(): void;
	openBluetoothSettings(): void;
	setKeepScreenOn(on: boolean): void;
	saveSetting(name: Setting, on: boolean): void;
	/** Takes anything: without a letter or digit, it's the usual name. Another adapter gets connected at once. */
	saveAdapterName(name: string): void;
	/** While it's open, Android's Back calls `car.back()`. The Software page, All readings, and a trip's details count as open too. */
	settingsOpen(open: boolean): void;
	/** While All readings is open, the state also has the raw signals, and `changed`. */
	readingsOpen(open: boolean): void;
	/** What's on the open screen, and how many seconds old each value may get, as JSON: `logic/showing.ts`. With every change. */
	showing(wishes: string): void;
	/** One of the pages behind Service's battery and fault code rows is open: the phone sends the history now, and again while it changes. */
	historyOpen(open: boolean): void;
	/** Service or its Health page is open: the phone sends the car's health now, and again when the server answered. */
	healthOpen(open: boolean): void;
	/** For a day. Only what's due can be. */
	snooze(id: string): void;
	unsnooze(id: string): void;
	/** How far a maintenance guide is, by the item's id: `Progress` in `logic/progress.ts` as JSON. Empty forgets it. */
	saveProgress(id: string, progress: string): void;
	/** Goes wherever Android can be told to allow the dot on the icon. */
	fixIconDot(): void;
	/** Discovery mode: `open` and `close` its page, `start`, `stop`, `choose`, `now`, `skip`, `drop`, `other`, and `reset`. */
	discovery(action: string, json: string): void;
	sendNow(): void;
	fixAutoStart(): void;
	/** Goes wherever the missing piece of `location` can be fixed. */
	fixLocation(): void;
	/** Walking directions to `parked.spot`, in a map app. */
	openDirections(): void;
	/** OpenStreetMap's copyright page. */
	openMapCredit(): void;
	/** One of the acknowledgements' or the guides' links, or one that stands in the CRM's notes. The phone opens no others. */
	openLink(address: string): void;
	openLog(): void;
}

declare global {
	interface Window {
		car?: {
			receive(state: CarState): void;
			receiveTrips(trips: TripSummary[]): void;
			receiveCrm(crm: Crm): void;
			/** Only with a CRM, and before `receiveCrm`. */
			receiveAttention(attention: Attention): void;
			/** Once, after `ready()`: everything that `saveProgress` kept, by id. */
			receiveProgress(progress: unknown): void;
			/** Someone tapped the maintenance notification. */
			openService(): void;
			/** Only while `historyOpen`. */
			receiveHistory(history: BatteryHistory): void;
			/** Only while `healthOpen`. */
			receiveHealth(health: CarHealth): void;
			/** Once, after `ready()`. */
			receiveSignalInfo(info: Record<string, SignalInfo>): void;
			back(): void;
		};
		CarNative?: CarNative;
	}
}
