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

	it('drops a line whose inline blocks all come out empty', () => {
		expect(resolveConditionals('x\n  {% if B %}shutdown{% endif %}\ny\n', values)).toBe('x\ny\n');
		expect(
			resolveConditionals('{% if B %}b{% endif %}{% if not A %}a{% endif %}\ny\n', values)
		).toBe('y\n');
		expect(resolveConditionals(' {% if A %}{% if B %}b{% endif %}{% endif %}\ny\n', values)).toBe(
			'y\n'
		);
		expect(
			resolveConditionals('x {% if B %}b{% endif %}\n {% if B %}b{% endif %}a\n', values)
		).toBe('x \n a\n');
		expect(resolveConditionals(' {% if A %}{% else %}x{% endif %}\ny\n', values)).toBe('y\n');
		expect(resolveConditionals(' {% if B %}{% else %}x{% endif %}\ny\n', values)).toBe(' x\ny\n');
	});

	it('reads a line of blank blocks beside the tags of longer blocks as a line of tags', () => {
		const nested = 'x\n {% if A %}{% if B %}a{% else %}{% endif %}{% endif %}\ny\n';
		expect(resolveConditionals(nested, values)).toBe('x\ny\n');
		const opener = ' {% if A %}{% if B %}b{% endif %}\nz\n{% endif %}\ny\n';
		expect(resolveConditionals(opener, values)).toBe('z\ny\n');
		const closer = '{% if A %}\nx\n{% endif %} {% if B %}b{% endif %}\nz\n';
		expect(resolveConditionals(closer, values)).toBe('x\nz\n');
		const inside = '{% if A %}\n {% if B %}b{% endif %}\n{% endif %}z\n';
		expect(resolveConditionals(inside, values)).toBe('z\n');
	});

	it('keeps the lines around a dropped line apart', () => {
		const opener = 'x{% if A %}\n {% if B %}b{% endif %}\n y\n{% endif %}\nz\n';
		expect(resolveConditionals(opener, values)).toBe('x\n y\nz\n');
		const closer = '{% if A %}\nx\n {% if B %}b{% endif %}\n{% endif %}y\n';
		expect(resolveConditionals(closer, values)).toBe('x\ny\n');
		const both = '{% if A %}x\n {% if B %}b{% endif %}\n{% endif %}y';
		expect(resolveConditionals(both, values)).toBe('x\ny');
		const elseStart = 'x{% if not A %}a\n{% else %}\n {% if B %}b{% endif %}\ny\n{% endif %}';
		expect(resolveConditionals(elseStart, values)).toBe('x\ny');
		const elseEnd = '{% if A %}\nx\n {% if B %}b{% endif %}\n{% else %}\nn\n{% endif %}y';
		expect(resolveConditionals(elseEnd, values)).toBe('x\ny');
		const tags =
			'x{% if not A %}\n {% if B %}b{% endif %} {% else %} {% if B %}b{% endif %}\ny\n{% endif %}';
		expect(resolveConditionals(tags, values)).toBe('x\ny');
	});

	it('keeps a line that holds more than blank one-line blocks', () => {
		expect(resolveConditionals('x {% if A %} {% endif %}y\n', values)).toBe('x  y\n');
		expect(resolveConditionals(' {% if A %}\u00a0{% endif %}\ny\n', values)).toBe(' \u00a0\ny\n');
		expect(resolveConditionals(' {% if\nB %}b{% endif %}\ny\n', values)).toBe(' \ny\n');
		const unread = 'x\n  {% if A and B %}{% endif %}{% if B %}y{% endif %}\nz\n';
		expect(resolveConditionals(unread, values)).toBe('x\n  {% if A and B %}{% endif %}\nz\n');
		const typed =
			'{% if B %}x{% endif %}{% if A %}\n\nfoo\n\n{% endif %} {% if B %}b{% endif %}\ny\n';
		expect(resolveConditionals(typed, values)).toBe('\nfoo\n\ny\n');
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
