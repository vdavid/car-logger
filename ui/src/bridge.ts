/** The contract with the Android half: docs/architecture.md, "UI bridge". */

export type Phase =
	| 'no-permission'
	| 'bluetooth-off'
	| 'not-paired'
	| 'connecting'
	| 'adapter-only'
	| 'live'
	| 'stopped';

export type Tier = 'fast' | 'medium' | 'slow' | 'once';

export interface Signal {
	num?: number;
	text?: string;
	ts: number;
	tier: Tier;
}

/** Where the car is: somewhere within `radiusM` of it. Never leaves the phone. */
export interface Spot {
	lat: number;
	lon: number;
	radiusM: number;
}

export type Setting = 'keepScreenOn' | 'learnDoors';

export interface CarState {
	/** Milliseconds, the phone's clock. */
	now: number;
	link: { phase: Phase; detail?: string; since: number };
	signals: Record<string, Signal>;
	upload: { pending: number; lastSuccess?: number; error?: string; sending?: boolean };
	trip?: { id: string; startedAt: number; startKm?: number };
	/** `built` is a date, YYYY-MM-DD. */
	app: { version: string; built: string };
	settings: Record<Setting, boolean>;
	/** Whether the app starts by itself in a vehicle. Missing until Android answered. */
	autoStart?: 'on' | 'off' | 'no-permission';
	/** Listening for the door signals went wrong, so it's off until the next start. */
	learningPaused?: boolean;
	/** Missing while the car answers, and when nobody knows. The spot is missing without a good location. */
	parked?: { at: number; spot?: Spot };
	/** Whether the app may note the spot: `not-always` is only while it's open. Missing until somebody looked. */
	location?: 'on' | 'not-always' | 'not-precise' | 'no-permission' | 'off';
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
	fuelL?: number;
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

export interface CarNative {
	ready(): void;
	connect(): void;
	disconnect(): void;
	openBluetoothSettings(): void;
	setKeepScreenOn(on: boolean): void;
	saveSetting(name: Setting, on: boolean): void;
	/** While it's open, Android's Back calls `car.back()`. The Software page and a trip's details count as open too. */
	settingsOpen(open: boolean): void;
	sendNow(): void;
	fixAutoStart(): void;
	/** Goes wherever the missing piece of `location` can be fixed. */
	fixLocation(): void;
	/** Walking directions to `parked.spot`, in a map app. */
	openDirections(): void;
	/** OpenStreetMap's copyright page. */
	openMapCredit(): void;
	openLog(): void;
}

declare global {
	interface Window {
		car?: {
			receive(state: CarState): void;
			receiveTrips(trips: TripSummary[]): void;
			receiveCrm(crm: Crm): void;
			back(): void;
		};
		CarNative?: CarNative;
	}
}
