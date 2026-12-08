import { describe, expect, it } from 'vitest';
import { err, ok, type Result } from './result.ts';

function parsePort(text: string): Result<number, string> {
	const port = Number(text);
	return Number.isInteger(port) && port > 0 && port < 65536
		? ok(port)
		: err(`Invalid port: ${text}`);
}

describe('Result', () => {
	it('carries a value on success', () => {
		expect(parsePort('22')).toEqual({ ok: true, value: 22 });
	});

	it('carries an error on failure', () => {
		expect(parsePort('abc')).toEqual({ ok: false, error: 'Invalid port: abc' });
	});
});
