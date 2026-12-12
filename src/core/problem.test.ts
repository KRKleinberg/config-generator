import { describe, expect, it } from 'vitest';
import { formatProblem } from './problem.ts';

describe('formatProblem', () => {
	it('prefixes the location when there is one', () => {
		expect(
			formatProblem({
				severity: 'error',
				code: 'missing-value',
				message: 'HOSTNAME has no value',
				location: { file: 'switch.j2', line: 12, column: 9 }
			})
		).toBe('switch.j2:12:9 - error missing-value: HOSTNAME has no value');
	});

	it('leaves the location out when there is none', () => {
		expect(
			formatProblem({ severity: 'warning', code: 'unused-value', message: 'VLAN is never used' })
		).toBe('warning unused-value: VLAN is never used');
		expect(formatProblem({ severity: 'info', code: 'x', message: 'y', location: undefined })).toBe(
			'info x: y'
		);
	});
});
