/** "abc123" as it stands on a Swedish plate: "ABC 123". Anything else (a personal plate) stays as it's written. */
export function formatPlate(plate: string): string {
	const text = plate.trim().toUpperCase();
	return text.replace(/^([A-ZÅÄÖ]{3})[\s-]?(\d\d[A-Z\d])$/, '$1 $2');
}
