/** The pages behind Service's rows. */
export type Past = 'blocks' | 'faults' | 'twelve' | Health;
/** The Health page, or the same with its card about EGR open. */
export type Health = 'health' | 'egr';
export const isHealth = (page: Past | null): page is Health => page === 'health' || page === 'egr';

export const spans = [
	{ value: 'drive', label: 'Drive' },
	{ value: 'month', label: '30 days' },
	{ value: 'all', label: 'All' }
] as const;
