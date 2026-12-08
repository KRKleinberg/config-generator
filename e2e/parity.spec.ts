import { expect, test } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as engine from '../src/engine/expression.ts';

declare function evaluateExpression(content: string): { text: string; filled: boolean };
declare function exprReferencesVars(content: string): string[];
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
