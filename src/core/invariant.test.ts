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

	it('takes only a boolean, so a count of 0 is never read as a failure', () => {
		const check = (count: number) => {
			invariant(count >= 0, 'negative count');
		};

		expect(() => {
			check(0);
		}).not.toThrow();
		expect(() => {
			// @ts-expect-error A number is not a condition.
			invariant(0, 'x');
		}).toThrow();
	});
});

describe('InvariantError', () => {
	it('is named on its prototype, not on each error', () => {
		const error = new InvariantError('x');

		expect(error.name).toBe('InvariantError');
		expect(Object.keys(error)).toEqual([]);
		expect(Object.keys(Object.getPrototypeOf(error) as object)).toEqual([]);
		expect(String(error)).toBe('InvariantError: x');
	});
});

describe('unreachable', () => {
	it('throws an InvariantError with the unexpected value', () => {
		expect(() => unreachable('x' as never)).toThrow(new InvariantError('Unreachable value: x'));
		expect(() => unreachable(new Error('y') as never)).toThrow('Unreachable value: Error: y');
	});

	it('leaves the fields of an object out of the message', () => {
		expect(() => unreachable({ kind: 'secret', value: 'P@ss' } as never)).toThrow(
			new InvariantError('Unreachable value: [object Object]')
		);
	});

	it('describes values that have no string form of their own', () => {
		expect(() => unreachable(Object.create(null) as never)).toThrow(
			'Unreachable value: [object Object]'
		);
		expect(() => unreachable(Symbol('s') as never)).toThrow('Unreachable value: Symbol(s)');
	});

	it('describes a proxy that throws on every read', () => {
		const { proxy, revoke } = Proxy.revocable({}, {});
		revoke();
		const trapped = new Proxy(
			{},
			{
				get() {
					throw new Error('trap');
				}
			}
		);
		for (const value of [proxy, trapped]) {
			expect(() => unreachable(value as never)).toThrow(InvariantError);
			expect(() => unreachable(value as never)).toThrow('Unreachable value: [object Object]');
		}
	});
});
