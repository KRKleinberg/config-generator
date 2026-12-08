import { describe, expect, it } from 'vitest';
import { invariant, InvariantError, unreachable } from './invariant.ts';

describe('invariant', () => {
	it('passes when the condition holds', () => {
		expect(() => {
			invariant(true, 'never thrown');
		}).not.toThrow();
	});

	it('throws an InvariantError when the condition fails', () => {
		expect(() => {
			invariant(false, 'boom');
		}).toThrow(new InvariantError('boom'));
	});
});

describe('unreachable', () => {
	it('throws with the unexpected value', () => {
		expect(() => unreachable('x' as never)).toThrow('Unreachable value: x');
	});
});
