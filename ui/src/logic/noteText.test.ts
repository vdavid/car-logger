import { describe, expect, it } from 'vitest';
import { blocksOf, piecesOf, safeLink } from './noteText';

const links = (text: string) => piecesOf(text).flatMap(({ href }) => href ?? []);
const plain = (text: string) =>
	piecesOf(text)
		.map(({ text }) => text)
		.join('');

describe('notes', () => {
	it('keep tags as the text they are', () => {
		const html = '<img src=x onerror=alert(1)> <b>not bold</b>';
		expect(piecesOf(html)).toEqual([{ text: html }]);
	});
	it('have links as they were written', () => {
		expect(piecesOf('See [the **video**](https://example.com/w?v=a_b) first')).toEqual([
			{ text: 'See ' },
			{ text: 'the video', href: 'https://example.com/w?v=a_b' },
			{ text: ' first' }
		]);
		expect(links('(https://example.org/manual_(2)). <https://example.net/x>, ok')).toEqual([
			'https://example.org/manual_(2)',
			'https://example.net/x'
		]);
		expect(links('[a](https://example.com "A title") **https://example.net/b**')).toEqual([
			'https://example.com',
			'https://example.net/b'
		]);
	});
	it('have no other links', () => {
		for (const address of [
			'http://example.com',
			'javascript:alert(1)',
			'intent://example.com',
			'file:///x',
			'//example.com',
			'https://known.example@example.com/',
			'https://',
			'https://example.com/%zz',
			'https://example.com/a\\_b'
		]) {
			expect(safeLink(address), address).toBeUndefined();
			expect(links(`[words](${address})`), address).toEqual([]);
			expect(plain(`[words](${address})`)).toContain('words');
		}
	});
	it('know bold, italic, code, and what a backslash protects', () => {
		expect(piecesOf('**a *b*** `c*d*` \\*e\\* snake_case_name [[Page|f]]')).toEqual([
			{ text: 'a ', bold: true },
			{ text: 'b', bold: true, italic: true },
			{ text: ' ' },
			{ text: 'c*d*', code: true },
			{ text: ' ' },
			{ text: '*' },
			{ text: 'e' },
			{ text: '*' },
			{ text: ' snake_case_name ' },
			{ text: 'f' }
		]);
	});
	it('fall into headings, paragraphs, and lists', () => {
		const blocks = blocksOf(
			'# Title\nOne\ntwo\n\nThree\n- a\n  more\n    - b\n2. c\n- [x] d\n\n---\n```\n**raw**\n```'
		);
		expect(
			blocks.map(({ kind, depth, marker, pieces }) =>
				[kind, depth, marker, pieces.map(({ text }) => text).join('')].join('|')
			)
		).toEqual([
			'heading|0||Title',
			'text|0||One\ntwo',
			'text|0||Three',
			'item|0|•|a\nmore',
			'item|2|•|b',
			'item|0|2.|c',
			'item|0|☑|d',
			'code|0||**raw**'
		]);
	});
	it('take odd and long ones in stride', () => {
		expect(blocksOf('')).toEqual([]);
		for (const odd of ['[', '**', '](', '[[[', '`', '_*_*'])
			expect(plain(odd.repeat(3000)).length).toBeGreaterThan(0);
	});
});
