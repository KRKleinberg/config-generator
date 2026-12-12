import { describe, expect, it } from 'vitest';
import {
	EXPRESSION_RE,
	evaluateExpression,
	expressionVariables,
	parseExpression,
	simplifyExpression
} from './expression.ts';

const values = new Map([
	['HOST', 'sw-01'],
	['DESC', '  Core Uplink  '],
	['BLANK', '   '],
	['A', 'a'],
	['B', ''],
	['C', 'c']
]);

describe('EXPRESSION_RE', () => {
	it('gives the same answer on every call', () => {
		expect([EXPRESSION_RE.test('{{ A }}'), EXPRESSION_RE.test('{{ A }}')]).toEqual([true, true]);
	});
});

describe('parseExpression', () => {
	it('splits the base from its filters', () => {
		expect(parseExpression(" HOST | default('x') | upper ")).toEqual({
			base: 'HOST',
			members: null,
			filters: [
				{ name: 'default', arg: 'x' },
				{ name: 'upper', arg: null }
			],
			malformed: []
		});
	});

	it('sets aside filter parts that do not parse', () => {
		expect(parseExpression('HOST | default(none) | upper').malformed).toEqual(['default(none)']);
		expect(parseExpression('HOST | upper | ').malformed).toEqual(['']);
		expect(parseExpression(`HOST | default('x")`).malformed).toEqual([`default('x")`]);
	});

	it('keeps a pipe inside a quoted argument', () => {
		expect(parseExpression("[A, B] | join(' | ')").filters).toEqual([{ name: 'join', arg: ' | ' }]);
	});

	it('reads backslash escapes in a quoted argument', () => {
		expect(parseExpression(String.raw`HOST | default('it\'s|x') | upper`).filters).toEqual([
			{ name: 'default', arg: "it's|x" },
			{ name: 'upper', arg: null }
		]);
		expect(parseExpression(String.raw`HOST | default("a \"b\" \\ \n")`).filters).toEqual([
			{ name: 'default', arg: String.raw`a "b" \ \n` }
		]);
	});
});

describe('evaluateExpression', () => {
	it('substitutes a value', () => {
		expect(evaluateExpression('HOST', values)).toEqual({ text: 'sw-01', filled: true });
	});

	it('treats a missing or blank value as unfilled', () => {
		expect(evaluateExpression('MISSING', values).filled).toBe(false);
		expect(evaluateExpression('BLANK', values).filled).toBe(false);
	});

	it('applies filters left to right', () => {
		expect(evaluateExpression('DESC | trim | upper', values).text).toBe('CORE UPLINK');
	});

	it('fills an empty value with its default', () => {
		expect(evaluateExpression("MISSING | default('n/a')", values)).toEqual({
			text: 'n/a',
			filled: true
		});
	});

	it('joins with nothing when join has no argument', () => {
		expect(evaluateExpression('[A, C] | join', values).text).toBe('ac');
	});

	it('joins the non-empty members of a list', () => {
		expect(evaluateExpression("[A, B, C] | join(';')", values).text).toBe('a;c');
		expect(evaluateExpression('[A, B, C]', values).text).toBe('a,c');
	});

	it('passes the value through an unknown filter', () => {
		expect(evaluateExpression('HOST | uppr', values).text).toBe('sw-01');
	});
});

describe('expressionVariables', () => {
	it('lists the variables an expression reads', () => {
		expect(expressionVariables("HOST | default('x')")).toEqual(['HOST']);
		expect(expressionVariables('[A, B] | join')).toEqual(['A', 'B']);
		expect(expressionVariables('not a var')).toEqual([]);
	});
});

describe('simplifyExpression', () => {
	it('drops the filters', () => {
		expect(simplifyExpression(" HOST | default('x') ")).toBe('{{ HOST }}');
	});

	it('shortens a list to its first two names', () => {
		expect(simplifyExpression('[A, B] | join')).toBe('{{A, B}}');
		expect(simplifyExpression('[A, B, C]')).toBe('{{A, B, ...}}');
	});
});
