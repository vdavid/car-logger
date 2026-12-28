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
}

export interface CarNative {
	ready(): void;
	connect(): void;
	disconnect(): void;
	openBluetoothSettings(): void;
	setKeepScreenOn(on: boolean): void;
	saveSetting(name: Setting, on: boolean): void;
	/** While it's open, Android's Back calls `car.back()`. */
	settingsOpen(open: boolean): void;
	sendNow(): void;
	fixAutoStart(): void;
	openLog(): void;
}

declare global {
	interface Window {
		car?: { receive(state: CarState): void; back(): void };
		CarNative?: CarNative;
	}
}
