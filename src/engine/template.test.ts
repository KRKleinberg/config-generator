import { describe, expect, it } from 'vitest';
import { resolveConditionals, stripComments, templateVariables } from './template.ts';

const values = new Map([
	['A', 'a'],
	['B', ''],
	['BLANK', '   ']
]);

describe('stripComments', () => {
	it('drops a whole-line comment with its line', () => {
		expect(stripComments('a\n{# note #}\nb\n')).toBe('a\nb\n');
	});

	it('drops an inline comment and keeps the line', () => {
		expect(stripComments('a {# note #}b\n')).toBe('a b\n');
	});

	it('drops a comment spanning lines', () => {
		expect(stripComments('a\n{# one\ntwo #}\nb')).toBe('a\nb');
	});

	it('ends a comment at its first #}, as Jinja does', () => {
		expect(stripComments('a {# one\n{# two #}\nb #}\n')).toBe('a \nb #}\n');
		expect(stripComments('{# a {# b #}\nc #}\n')).toBe('c #}\n');
		expect(stripComments('{# a #} b #}\n')).toBe(' b #}\n');
	});
});

describe('resolveConditionals', () => {
	it('keeps the body when the value is filled', () => {
		expect(resolveConditionals('{% if A %}\nx\n{% endif %}\ny\n', values)).toBe('x\ny\n');
	});

	it('drops the block when the value is empty, blank or missing', () => {
		for (const name of ['B', 'BLANK', 'MISSING']) {
			expect(resolveConditionals(`{% if ${name} %}\nx\n{% endif %}\ny\n`, values)).toBe('y\n');
		}
	});

	it('negates with not', () => {
		expect(resolveConditionals('{% if not B %}\nx\n{% endif %}\n', values)).toBe('x\n');
	});

	it('picks the else branch', () => {
		const template = '{% if B %}\nx\n{% else %}\nz\n{% endif %}\n';
		expect(resolveConditionals(template, values)).toBe('z\n');
	});

	it('resolves nested blocks from the inside out', () => {
		const template =
			'{% if A %}\nx\n  {% if B %}\n  y\n  {% else %}\n  z\n  {% endif %}\n{% endif %}\n';
		expect(resolveConditionals(template, values)).toBe('x\n  z\n');
	});

	it('resolves inline blocks within a line', () => {
		expect(resolveConditionals('a{% if A %}-x{% endif %}{% if B %}-y{% endif %}\n', values)).toBe(
			'a-x\n'
		);
	});

	it('leaves no blank line for an empty branch', () => {
		const template = '{% if A %}\n{% else %}\nz\n{% endif %}\ny\n';
		expect(resolveConditionals(template, values)).toBe('y\n');
	});

	it('keeps a typed blank line', () => {
		expect(resolveConditionals('{% if A %}\n\n{% endif %}\ny\n', values)).toBe('\ny\n');
	});

	it('resolves past 50 levels of nesting', () => {
		const template = '{% if A %}'.repeat(60) + 'x' + '{% endif %}'.repeat(60);
		expect(resolveConditionals(template, values)).toBe('x');
	});
});

describe('templateVariables', () => {
	it('lists each variable once, in order of first use', () => {
		expect(
			templateVariables(
				'{% if SNMP %}\nsnmp {{ COMMUNITY }} {{ HOST | upper }}\n{% endif %}\n{{ [HOST, SITE] | join }}\n'
			)
		).toEqual(['SNMP', 'COMMUNITY', 'HOST', 'SITE']);
	});

	it('skips comments and anything that is not a variable', () => {
		expect(
			templateVariables(
				'{# {{ OLD }} #}\n{{ not a var }} {% if .x %}{% if A and B %}{% if not C %}'
			)
		).toEqual(['C']);
	});

	it('finds a condition that follows a broken expression', () => {
		expect(templateVariables('a {{ X } {% if VLAN %}b{% endif %} {{ Y }}\n{{ Z }}')).toEqual([
			'VLAN',
			'Z'
		]);
	});
});
