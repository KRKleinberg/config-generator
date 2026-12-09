import { describe, expect, it } from 'vitest';
import { fieldError, fieldTypes, type FieldRules } from './fields.ts';

const rules = (overrides: Partial<FieldRules>): FieldRules => ({
	type: null,
	range: null,
	regex: null,
	error: null,
	choices: null,
	...overrides
});

describe('fieldTypes', () => {
	it('accepts IPv4 addresses without leading zeros', () => {
		const { test } = fieldTypes.ipv4;

		expect(test('10.0.0.1')).toBe(true);
		expect(test('255.255.255.255')).toBe(true);
		expect(test('10.0.0.01')).toBe(false);
		expect(test('256.0.0.1')).toBe(false);
		expect(test('10.0.0')).toBe(false);
	});

	it('tells subnet masks from wildcard masks', () => {
		expect(fieldTypes.mask.test('255.255.255.0')).toBe(true);
		expect(fieldTypes.mask.test('0.0.0.255')).toBe(false);
		expect(fieldTypes.wildcard.test('0.0.0.255')).toBe(true);
		expect(fieldTypes.wildcard.test('255.255.255.0')).toBe(false);
		expect(fieldTypes.mask.test('255.0.255.0')).toBe(false);
	});

	it('accepts the all-zeros and all-ones masks', () => {
		for (const type of ['mask', 'wildcard'] as const) {
			expect(fieldTypes[type].test('0.0.0.0')).toBe(true);
			expect(fieldTypes[type].test('255.255.255.255')).toBe(true);
		}
	});

	it('limits VLANs to 1-4094 and hostnames to 63 characters', () => {
		expect(fieldTypes.vlan.test('4094')).toBe(true);
		expect(fieldTypes.vlan.test('4095')).toBe(false);
		expect(fieldTypes.vlan.test('0')).toBe(false);
		expect(fieldTypes.hostname.test(`s${'w'.repeat(62)}`)).toBe(true);
		expect(fieldTypes.hostname.test(`s${'w'.repeat(63)}`)).toBe(false);
		expect(fieldTypes.hostname.test('sw-')).toBe(false);
	});
});

describe('fieldError', () => {
	it('passes blank values and dropdowns', () => {
		expect(fieldError('  ', rules({ type: 'int' }))).toBeNull();
		expect(fieldError('x', rules({ type: 'int', choices: ['a', 'b'] }))).toBeNull();
	});

	it('names the range a number or VLAN must be in', () => {
		expect(fieldError('x', rules({ type: 'int' }))).toBe('Enter a whole number');
		expect(fieldError('5', rules({ type: 'int', range: [10, 20] }))).toBe(
			'Enter a number from 10 to 20'
		);
		expect(fieldError('5000', rules({ type: 'vlan' }))).toBe('Enter a VLAN from 1 to 4094');
		expect(fieldError('5', rules({ type: 'vlan', range: [10, 20] }))).toBe(
			'Enter a VLAN from 10 to 20'
		);
	});

	it('checks the regex last and prefers the custom error', () => {
		expect(fieldError(' 12 ', rules({ regex: /^\d{2}$/ }))).toBeNull();
		expect(fieldError('123', rules({ regex: /^\d{2}$/ }))).toBe('Invalid format');
		expect(fieldError('x', rules({ type: 'ipv4', error: 'Use the management IP' }))).toBe(
			'Use the management IP'
		);
	});
});
