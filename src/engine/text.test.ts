import { describe, expect, it } from 'vitest';
import { everyMatch, normalizeLineEndings } from './text.ts';

describe('normalizeLineEndings', () => {
	it('turns Windows and old Mac line breaks into \\n', () => {
		expect(normalizeLineEndings('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
		expect(normalizeLineEndings('\r\n\r\n')).toBe('\n\n');
	});
});

describe('everyMatch', () => {
	it('copies a regex with the g flag, keeping its other flags and leaving it as it was', () => {
		const shared = /\u{E000}x/u;
		const copy = everyMatch(shared);

		expect(copy.flags).toBe('gu');
		expect('\u{E000}x \u{E000}x'.match(copy)).toEqual(['\u{E000}x', '\u{E000}x']);
		expect(shared.flags).toBe('u');
	});

	it('keeps the flags of a regex that already has the g flag', () => {
		expect(everyMatch(/a/gi).flags).toBe('gi');
	});
});
