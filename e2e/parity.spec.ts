import { expect, test } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as engine from '../src/engine/expression.ts';
import { resolveConditionals, stripComments } from '../src/engine/template.ts';

declare function evaluateExpression(content: string): { text: string; filled: boolean };
declare function exprReferencesVars(content: string): string[];
declare function processConditionals(template: string, values: Record<string, string>): string;
declare function stripTemplateComments(text: string): string;
declare const formValues: Record<string, string>;

const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

const values: Record<string, string> = {
	HOST: 'sw-01',
	MIXED: '  Core Uplink  ',
	BLANK: '   ',
	EMPTY: '',
	A: 'a',
	B: 'b',
	C: '',
	BANG: 'P@ss!NOTE:1 ! x',
	PIPE: 'x|y'
};

const expressions = [
	'HOST',
	' HOST ',
	'MISSING',
	'BLANK',
	'EMPTY',
	'HOST | upper',
	'MIXED | trim | upper',
	'MIXED | lower',
	'MISSING | default("n/a")',
	"MISSING | default('')",
	'BLANK | default',
	'HOST | default("x")',
	'[A, B, C]',
	'[A, B, C] | join(";")',
	"[A, B] | join(' | ')",
	'[C, MISSING] | default("none")',
	'[C] | join',
	'[A, B] | join',
	'[A, B] | upper | join("-")',
	'HOST | uppr',
	'HOST | join(",")',
	'HOST | upper(',
	'BANG',
	'PIPE',
	'HOST || upper',
	'[A, [B]] | join',
	'not a var',
	'9X | upper',
	'a.b-c'
];

const templates = [
	'{% if A %}\nx\n{% endif %}\ny\n',
	'{% if C %}\nx\n{% endif %}\ny\n',
	'a\n{% if C %}\nx\n{% endif %}\nb\n',
	'{% if BLANK %}\nx\n{% endif %}\n',
	'{% if MISSING %}\nx\n{% endif %}\n',
	'{% if not C %}\nx\n{% endif %}\n',
	'{%if A%}\nx\n{%endif%}\n',
	'{%   if   not   A   %}\nx\n{%   endif   %}\n',
	'{% if A %}\nx\n{% else %}\ny\n{% endif %}\n',
	'{% if C %}\nx\n{% else %}\ny\n{% endif %}\nz',
	'{% if A %}\nouter\n  {% if C %}\n  inner\n  {% else %}\n  other\n  {% endif %}\n{% endif %}\nend\n',
	'  {% if A %} {% if not C %}\nboth\n  {% endif %}  {% endif %}  \nend\n',
	'hostname {% if A %}a{% else %}b{% endif %}-x\n',
	'x{% if C %} y{% endif %}\nz\n',
	'{% if C %}y{% endif %} rest\n',
	'a {% if A %}\nb\n{% endif %} c\n',
	'{% if A %}\n{% else %}\nno\n{% endif %}\nend\n',
	'a\n{% if A %}\n{% else %}\nno\n{% endif %}\nb\n',
	'{% if A %}\n\n{% endif %}\nend\n',
	'{% if A %}\nx\n\n{% else %}\n\ny\n{% endif %}\n',
	'x\n{% if A %}\ny\n{% endif %}',
	'{% if C %}a{% else %}b{% endif %}',
	'{% if A %}{% endif %}\nx\n',
	'{% if a.b-c %}\nx\n{% endif %}\n',
	'{% if A\n%}\nx\n{% endif %}\n',
	'{% if HOST %}\nhostname {{ HOST }}\n{% endif %}\n',
	'{% if A %}\r\nx\r\n{% endif %}\r\n',
	'{% if A and B %}\nx\n{% endif %}\n',
	"{% if A == 'a' %}\nx\n{% endif %}\n",
	'{%- if A -%}\nx\n{%- endif -%}\n',
	'{% if C %}\nx\n{% elif A %}\ny\n{% endif %}\n',
	'{% if A %}\nx\n',
	'x\n{% endif %}\ny\n',
	'{# whole #}\nx {# inline #}y\n  {# a #} {# b #}  \n{#\nmulti\n#}\nz\n',
	'x {# open\ny\n',
	'{% if C %}\n{# {% endif %} #}\nx\n{% endif %}\ny\n',
	'{% if A %}\n{# note #}\nx\n{% endif %}\n',
	'{% if A %}'.repeat(20) + 'x' + '{% endif %}'.repeat(20)
];

test('expressions evaluate exactly as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.values);
			return input.expressions.map((content) => ({
				...evaluateExpression(content),
				vars: exprReferencesVars(content)
			}));
		},
		{ values, expressions }
	);

	const map = new Map(Object.entries(values));
	const actual = expressions.map((content) => ({
		...engine.evaluateExpression(content, map),
		vars: engine.expressionVariables(content)
	}));

	expect(actual).toEqual(expected);
});

test('conditionals and comments resolve exactly as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.values);
			return input.templates.map((text) =>
				processConditionals(stripTemplateComments(text), formValues)
			);
		},
		{ values, templates }
	);

	const map = new Map(Object.entries(values));
	const actual = templates.map((text) => resolveConditionals(stripComments(text), map));

	expect(actual).toEqual(expected);
});
