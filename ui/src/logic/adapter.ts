/** What the adapter calls itself in Bluetooth. The phone decides who matches: `AdapterName.kt`. */
export const usualName = 'VLINK';

const key = (name: string) => name.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');

/** What the phone makes of a typed name, so the field can show it right away. */
export function tidyName(typed: string): string {
	const name = typed
		.replace(/\p{Cc}/gu, '')
		.trim()
		.slice(0, 60)
		.trim();
	return key(name) ? name : usualName;
}

/** Whether the name finds this device: `VLINK` also finds `V-LINK` and `Android-Vlink`. A very short one has to match whole. */
export function finds(name: string, device: string): boolean {
	const part = key(tidyName(name));
	const whole = key(device);
	return whole === part || (part.length >= 3 && whole.includes(part));
}
