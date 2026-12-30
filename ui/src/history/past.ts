/** The pages behind Service's rows. */
export type Past = 'blocks' | 'faults' | 'twelve';

export const spans = [
	{ value: 'drive', label: 'Drive' },
	{ value: 'month', label: '30 days' },
	{ value: 'all', label: 'All' }
] as const;
