import type { CarNative, CarState, Phase } from '../bridge';
import { usualName } from './adapter';

export interface Screen {
	/** A few words for the status line. */
	status: string;
	/** Missing when the numbers speak for themselves. */
	message?: {
		title: string;
		body: string;
		action?: {
			label: string;
			call: keyof Pick<CarNative, 'connect' | 'reconnect' | 'openBluetoothSettings'>;
		};
	};
}

const screens: Record<Phase, Screen> = {
	'no-permission': {
		status: 'No Bluetooth access',
		message: {
			title: 'The app can’t use Bluetooth yet',
			body: 'That’s how it talks to the car. Allow “Nearby devices”, and it connects by itself from then on.',
			action: { label: 'Allow access', call: 'connect' }
		}
	},
	'bluetooth-off': {
		status: 'Bluetooth is off',
		message: {
			title: 'Bluetooth is off',
			body: 'Turn it on, and the app finds the adapter.',
			action: { label: 'Open Bluetooth settings', call: 'openBluetoothSettings' }
		}
	},
	'not-paired': {
		status: 'Not paired',
		message: {
			title: 'The adapter isn’t paired yet',
			body: 'Pair the phone with “NAME” in the Bluetooth settings. If it asks for a PIN, it’s 1234.',
			action: { label: 'Open Bluetooth settings', call: 'openBluetoothSettings' }
		}
	},
	connecting: {
		status: 'Connecting',
		message: {
			title: 'Looking for the car',
			body: 'The app keeps trying. The numbers show up as soon as the adapter answers.',
			action: { label: 'Reconnect', call: 'reconnect' }
		}
	},
	'adapter-only': {
		status: 'Car is off',
		message: {
			title: 'The car is off',
			body: 'The adapter answers, the car doesn’t. Start the car, and the numbers come in.',
			action: { label: 'Reconnect', call: 'reconnect' }
		}
	},
	'car-silent': {
		status: 'Car is on, no data',
		message: {
			title: 'The car is on, but its data doesn’t come through',
			body: 'Switch the car off and on again. If that doesn’t help, unplug the adapter, wait ten seconds, and plug it in firmly. The app keeps trying meanwhile.',
			action: { label: 'Reconnect', call: 'reconnect' }
		}
	},
	live: { status: 'Connected' },
	stopped: {
		status: 'Not connected',
		message: {
			title: 'The car isn’t connected',
			body: 'The app looks for it when you open the app, and when the phone notices you’re driving.',
			action: { label: 'Reconnect', call: 'reconnect' }
		}
	}
};

/** The settings' lines about starting by itself. No fix means there's nothing to tap. */
export function autoStartLine(state: CarState['autoStart']): { text: string; fix?: string } {
	switch (state) {
		case 'on':
			return { text: 'On. When the phone notices you’re in a vehicle, the app looks for the car.' };
		case 'off':
			return {
				text: 'Off. Android didn’t turn it on, so open the app when you drive.',
				fix: 'Try again'
			};
		case 'no-permission':
			return {
				text: 'This needs permission to notice that you’re in a vehicle. Android calls it “physical activity”.',
				fix: 'Allow it'
			};
		default:
			return { text: 'Checking with Android' };
	}
}

/** The settings' lines about the parking spot. */
export function locationLine(state: CarState['location']): { text: string; fix?: string } {
	switch (state) {
		case 'on':
			return { text: 'On. The app notes it at the end of a drive, on this phone only.' };
		case 'not-always':
			return {
				text: 'Works only while the app is open. For the other drives, pick “Allow all the time”.',
				fix: 'Allow it'
			};
		case 'not-precise':
			return {
				text: 'The phone shares only a rough location, too rough to find a car. This needs the precise one.',
				fix: 'Allow it'
			};
		case 'no-permission':
			return {
				text: 'With your phone’s location, the app can show where the car is parked.',
				fix: 'Allow it'
			};
		case 'off':
			return { text: 'Location is off on this phone.', fix: 'Turn it on' };
		default:
			return { text: 'Checking with Android' };
	}
}

/** The speed comes every second, so after this long without anything, the numbers on the screen are old ones. */
const quietAfter = 5000;

/** The adapter measures these itself, so they say nothing about the car. */
const adapterOwn = ['battery_12v', 'battery_12v_source'];

const lastHeard = (state: CarState) =>
	Math.max(
		-Infinity,
		...Object.entries(state.signals).flatMap(([key, { ts }]) =>
			adapterOwn.includes(key) ? [] : [ts]
		)
	);

/** Whether values arrive right now. A connection alone says little. */
export const isFlowing = (state: CarState | null, now: number) =>
	state?.link.phase === 'live' && now - lastHeard(state) <= quietAfter;

/** The status line. “Connected” only while values arrive. */
export function statusOf(state: CarState | null, now: number, screen: Screen): string {
	if (state?.link.phase !== 'live' || isFlowing(state, now)) return screen.status;
	const heard = lastHeard(state);
	return heard < state.link.since
		? 'Waiting for the first values'
		: `No new values for ${Math.floor((now - heard) / 1000)} s`;
}

/** On the road there's only the status line: no message, and nothing to tap. */
export function screenFor(phase: Phase | undefined, driving: boolean, adapter = usualName): Screen {
	if (!phase) return { status: 'Starting' };
	const screen = screens[phase];
	const { message } = screen;
	if (!driving)
		return message
			? { ...screen, message: { ...message, body: message.body.replace('NAME', () => adapter) } }
			: screen;
	return { status: phase === 'connecting' ? 'Reconnecting' : screen.status };
}
