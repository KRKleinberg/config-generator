import { describe, expect, it } from 'vitest';
import { normalizeLineEndings } from './text.ts';

describe('normalizeLineEndings', () => {
	it('turns Windows and old Mac line breaks into \\n', () => {
		expect(normalizeLineEndings('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
		expect(normalizeLineEndings('\r\n\r\n')).toBe('\n\n');
	});
});
