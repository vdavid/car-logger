<script lang="ts">
	import icons from '../icons.json';
	import type { IconName } from '../logic/icons';

	interface Props {
		name: IconName;
		size?: number;
		/** Only for an icon that says something the text around it doesn't. */
		label?: string;
		/** The other way around. */
		flip?: boolean;
	}
	let { name, size = 22, label, flip = false }: Props = $props();
	const line = $derived((icons.line as Partial<Record<IconName, string>>)[name]);
	const solid = $derived((icons.solid as Partial<Record<IconName, string>>)[name]);
</script>

<svg
	class={['icon', { line, flip }]}
	viewBox="0 0 24 24"
	width={size}
	height={size}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	<path d={line ?? solid} />
</svg>

<style>
	svg {
		display: block;
		flex: none;
		fill: currentcolor;
	}
	/* Tabler's own is 2. A bit less goes better with the font, and with the car symbols from Pictogrammers. */
	.line {
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.flip {
		scale: -1 1;
	}
</style>
