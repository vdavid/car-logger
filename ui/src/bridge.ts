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

export interface CarState {
	/** Milliseconds, the phone's clock. */
	now: number;
	link: { phase: Phase; detail?: string; since: number };
	signals: Record<string, Signal>;
	upload: { pending: number; lastSuccess?: number; error?: string };
	trip?: { id: string; startedAt: number; startKm?: number };
}

export interface CarNative {
	ready(): void;
	connect(): void;
	disconnect(): void;
	openBluetoothSettings(): void;
	setKeepScreenOn(on: boolean): void;
}

declare global {
	interface Window {
		car?: { receive(state: CarState): void };
		CarNative?: CarNative;
	}
}
