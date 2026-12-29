/**
 * The owner's notes from the CRM: Markdown, read into plain pieces that a component writes as text. There's no HTML on the way,
 * so whatever looks like a tag is shown as it is.
 */

export interface Piece {
	text: string;
	bold?: boolean;
	italic?: boolean;
	code?: boolean;
	/** Always https, and letter by letter as in the notes: that's what `Links.kt` compares. */
	href?: string;
}
export interface Block {
	kind: 'heading' | 'text' | 'item' | 'code';
	/** For an item: how far it's indented, and its number or bullet. */
	depth: number;
	marker?: string;
	pieces: Piece[];
}

const label = String.raw`((?:\\.|[^\[\]\\]|\[[^\[\]]*\])*)`;
const target = String.raw`\(\s*<?((?:[^()\s<>]|\([^()\s]*\))*)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)`;
const patterns = [
	String.raw`\\([!-/:-@\[-${'`'}{-~])`,
	'`([^`\\n]+)`',
	String.raw`!?\[${label}\]${target}`,
	String.raw`\[\[(?:[^\[\]|\n]*\|)?([^\[\]|\n]+)\]\]`,
	'<(https?://[^\\s<>]+)>',
	'(https?://[^\\s<>"`]+)',
	String.raw`\*\*(?=\S)([^\n]*?\S)\*\*(?!\*)`,
	String.raw`(?<![\w_])__(?=\S)([^\n]*?\S)__(?![\w_])`,
	String.raw`\*(?=[^\s*])([^*\n]*[^\s*])\*`,
	String.raw`(?<![\w_])_(?=[^\s_])([^_\n]*[^\s_])_(?![\w_])`
];
const inline = () => new RegExp(patterns.join('|'), 'g');

/** Only what the phone would open too: https, a host, nobody's name in front of it, and nothing it can't read. */
export function safeLink(address: string): string | undefined {
	if (!address.startsWith('https://') || /[\s\\"`<>{}|^[\]]/.test(address)) return undefined;
	try {
		const { protocol, hostname, username, password } = new URL(address);
		const whole = !/%(?![\da-f]{2})/i.test(address);
		return protocol === 'https:' && hostname && !username && !password && whole
			? address
			: undefined;
	} catch {
		return undefined;
	}
}

/** A bare address ends before the sentence does. A bracket stays when it was opened inside. */
function trimmed(address: string): string {
	let end = address.length;
	for (; end > 0; end--) {
		const last = address[end - 1];
		if (/[.,;:!?*_'’”…]/.test(last)) continue;
		const rest = address.slice(0, end);
		if (last === ')' && rest.split(')').length > rest.split('(').length) continue;
		if (last === ']') continue;
		break;
	}
	return address.slice(0, end);
}

export function piecesOf(text: string, style: Omit<Piece, 'text'> = {}, depth = 0): Piece[] {
	const pieces: Piece[] = [];
	const add = (piece: Piece) => {
		if (piece.text) pieces.push({ ...style, ...piece });
	};
	const link = (words: string, address: string) =>
		add({ text: words, ...(!style.href && safeLink(address) ? { href: address } : {}) });
	const inside = (words: string, more: Omit<Piece, 'text'>) =>
		depth < 4
			? pieces.push(...piecesOf(words, { ...style, ...more }, depth + 1))
			: add({ text: words, ...more });
	const pattern = inline();
	let from = 0;
	for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
		const [, plain, code, words, to, wiki, angled, bare, bold, bold2, italic, italic2] = found;
		add({ text: text.slice(from, found.index) });
		from = found.index + found[0].length;
		if (plain !== undefined) add({ text: plain });
		else if (code !== undefined) add({ text: code, code: true });
		else if (words !== undefined) {
			const shown = piecesOf(words, {}, 4)
				.map(({ text }) => text)
				.join('')
				.trim();
			link(shown || 'Link', to);
		} else if (wiki !== undefined) add({ text: wiki });
		else if (angled !== undefined) link(angled, angled);
		else if (bare !== undefined) {
			const address = trimmed(bare);
			link(address, address);
			from = pattern.lastIndex = found.index + address.length;
		} else if (bold !== undefined || bold2 !== undefined) inside(bold ?? bold2, { bold: true });
		else inside(italic ?? italic2, { italic: true });
	}
	add({ text: text.slice(from) });
	return pieces;
}

export function blocksOf(notes: string): Block[] {
	const raw: { kind: Block['kind']; depth: number; marker?: string; lines: string[] }[] = [];
	let fence = false;
	/** The next line starts something new. */
	let gap = true;
	for (const line of notes.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) {
			fence = !fence;
			gap = true;
			continue;
		}
		const last = raw.at(-1);
		if (fence) {
			if (gap || last?.kind !== 'code') raw.push({ kind: 'code', depth: 0, lines: [line] });
			else last.lines.push(line);
			gap = false;
			continue;
		}
		const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*$/);
		const item = line.match(/^(\s*)([-*+]|\d{1,3}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/);
		if (!line.trim() || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) gap = true;
		else if (heading) {
			raw.push({ kind: 'heading', depth: 0, lines: [heading[1]] });
			gap = true;
		} else if (item) {
			const [, indent, mark, box, words] = item;
			const bullet = /\d/.test(mark) ? mark.replace(')', '.') : '•';
			const marker = box === undefined ? bullet : box === ' ' ? '☐' : '☑';
			const depth = Math.min(3, Math.floor(indent.length / 2));
			raw.push({ kind: 'item', depth, marker, lines: [words] });
			gap = false;
		} else {
			const words = line.replace(/^\s*>\s?/, '').trim();
			if (last && last.kind !== 'heading' && last.kind !== 'code' && !gap) last.lines.push(words);
			else if (last?.kind === 'item' && /^\s{2,}/.test(line)) last.lines.push(words);
			else raw.push({ kind: 'text', depth: 0, lines: [words] });
			gap = false;
		}
	}
	return raw.map(({ kind, depth, marker, lines }) => {
		const text = lines.join('\n');
		return { kind, depth, marker, pieces: kind === 'code' ? [{ text }] : piecesOf(text) };
	});
}
