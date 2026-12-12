import { describe, expect, it } from 'vitest';
import { restoreTokens, token, TOKEN_RE } from './tokens.ts';

describe('token', () => {
	it('holds no ASCII digit, whitespace or word character', () => {
		for (const index of [0, 7, 10, 305, 1234567890]) expect(token(index)).not.toMatch(/[\w\s]/);
	});

	it('is found the same way on every call', () => {
		expect([TOKEN_RE.test(token(3)), TOKEN_RE.test(token(3))]).toEqual([true, true]);
	});
});

describe('restoreTokens', () => {
	it('puts each value back where its token stands', () => {
		const values = Array.from({ length: 12 }, (_, index) => `v${String(index)}`);
		expect(restoreTokens(`${token(11)} ${token(0)}${token(1)} ${token(10)}`, values)).toBe(
			'v11 v0v1 v10'
		);
	});
});
