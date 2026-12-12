import { describe, expect, it } from 'vitest';
import {
	EXPRESSION_RE,
	evaluateExpression,
	expressionVariables,
	parseExpression,
	simplifyExpression
} from './expression.ts';
import { everyMatch } from './text.ts';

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

	it('reads quoted filter arguments whole, so a }} in them does not end the expression', () => {
		expect(EXPRESSION_RE.exec("x {{ A | default('}} y') }} z")?.[1]).toBe(" A | default('}} y') ");
		expect(EXPRESSION_RE.exec('{{ A | default("a\\"}}") }}')?.[1]).toBe(' A | default("a\\"}}") ');
		expect(EXPRESSION_RE.exec("{{ A | replace('}}', ', ') }}")?.[1]).toBe(
			" A | replace('}}', ', ') "
		);
	});

	it('reads a quote outside a filter argument as a character', () => {
		const all = (text: string) =>
			[...text.matchAll(everyMatch(EXPRESSION_RE))].map(([match]) => match);

		expect(EXPRESSION_RE.exec('{{ A | default("x) }} y')?.[1]).toBe(' A | default("x) ');
		expect(EXPRESSION_RE.exec("{{ A }} it's {{ B }}")?.[1]).toBe(' A ');
		expect(all("x {{ A | default('none) }} on {{ B | default('Gi0/1') }}")).toEqual([
			"{{ A | default('none) }}",
			"{{ B | default('Gi0/1') }}"
		]);
		expect(all("{{ it's }} and {{ B | default('y') }}")).toEqual([
			"{{ it's }}",
			"{{ B | default('y') }}"
		]);
		expect(all('{{ A | default("C:\\") }}')).toEqual(['{{ A | default("C:\\") }}']);
	});

	it('passes over a long line of unclosed expressions quickly', () => {
		const line = "{{ ('".repeat(4000);
		const started = performance.now();
		expect(line.match(everyMatch(EXPRESSION_RE))).toBeNull();
		expect(performance.now() - started).toBeLessThan(250);
	});

	it('never reads across a line break', () => {
		expect(EXPRESSION_RE.exec('{{ A\u2028B }} {{ C }}')?.[1]).toBe(' C ');
		expect(EXPRESSION_RE.exec("{{ A | default('x\ny') }} {{ C }}")?.[1]).toBe(' C ');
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

	it('keeps a pipe inside quoted arguments', () => {
		expect(parseExpression("[A, B] | join(' | ')").filters).toEqual([{ name: 'join', arg: ' | ' }]);
		expect(parseExpression("A | replace('a|b', 'c')").malformed).toEqual(["replace('a|b', 'c')"]);
	});

	it('splits at a pipe after a quote that is not a whole argument', () => {
		expect(parseExpression("A | default('x | upper")).toEqual({
			base: 'A',
			members: null,
			filters: [{ name: 'upper', arg: null }],
			malformed: ["default('x"]
		});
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

	it('gives no value to a name that starts with a digit', () => {
		const numbered = new Map([
			['10', 'ten'],
			['1A', 'one'],
			['A1', 'a']
		]);

		expect(evaluateExpression('10', numbered)).toEqual({ text: '', filled: false });
		expect(evaluateExpression('[10, 1A, A1] | join', numbered).text).toBe('a');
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

	it('reads a name that starts with a digit as no variable, as Jinja does', () => {
		expect(expressionVariables('10')).toEqual([]);
		expect(expressionVariables('10G_UPLINK | upper')).toEqual([]);
		expect(expressionVariables('[_A, 1B, A1]')).toEqual(['_A', 'A1']);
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
