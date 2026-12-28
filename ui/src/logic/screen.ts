import type { CarNative, CarState, Phase } from '../bridge';

export interface Screen {
	/** A few words for the status line. */
	status: string;
	/** Missing when the numbers speak for themselves. */
	message?: {
		title: string;
		body: string;
		action?: { label: string; call: keyof Pick<CarNative, 'connect' | 'openBluetoothSettings'> };
	};
}

const screens: Record<Phase, Screen> = {
	'no-permission': {
		status: 'No Bluetooth access',
		message: {
			title: 'I can’t use Bluetooth yet',
			body: 'That’s how I talk to the car. Allow “Nearby devices”, and I’ll connect on my own from then on.',
			action: { label: 'Allow access', call: 'connect' }
		}
	},
	'bluetooth-off': {
		status: 'Bluetooth is off',
		message: {
			title: 'Bluetooth is off',
			body: 'Turn it on, and I’ll find the adapter.',
			action: { label: 'Open Bluetooth settings', call: 'openBluetoothSettings' }
		}
	},
	'not-paired': {
		status: 'Not paired',
		message: {
			title: 'The adapter isn’t paired yet',
			body: 'Pair the phone with “OBDII” in the Bluetooth settings. If it asks for a PIN, it’s 1234.',
			action: { label: 'Open Bluetooth settings', call: 'openBluetoothSettings' }
		}
	},
	connecting: {
		status: 'Connecting',
		message: {
			title: 'Looking for the car',
			body: 'I’ll keep trying. The numbers show up as soon as the adapter answers.'
		}
	},
	'adapter-only': {
		status: 'Car is off',
		message: {
			title: 'The car is off',
			body: 'The adapter answers, the car doesn’t. Start the car, and the numbers come in.'
		}
	},
	live: { status: 'Connected' },
	stopped: {
		status: 'Paused',
		message: {
			title: 'Logging is paused',
			body: 'I look for the car when you open me, and when the phone notices you’re driving.',
			action: { label: 'Start logging', call: 'connect' }
		}
	}
};

/** The settings' lines about starting by itself. No fix means there's nothing to tap. */
export function autoStartLine(state: CarState['autoStart']): { text: string; fix?: string } {
	switch (state) {
		case 'on':
			return { text: 'On. When the phone notices you’re in a vehicle, I look for the car.' };
		case 'off':
			return {
				text: 'Off. Android didn’t turn it on, so open me when you drive.',
				fix: 'Try again'
			};
		case 'no-permission':
			return {
				text: 'I need permission to notice that you’re in a vehicle. Android calls it “physical activity”.',
				fix: 'Allow it'
			};
		default:
			return { text: 'Checking with Android' };
	}
}

/** On the road there's only the status line: no message, and nothing to tap. */
export function screenFor(phase: Phase | undefined, driving: boolean): Screen {
	if (!phase) return { status: 'Starting' };
	const screen = screens[phase];
	if (!driving) return screen;
	return { status: phase === 'connecting' ? 'Reconnecting' : screen.status };
}
