import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dialects, type DialectId } from '../src/engine/dialect.ts';
import { renderConfig } from '../src/engine/render.ts';
import { compileSyntax, defaultOutputSettings, markerLeader } from '../src/engine/syntax.ts';

interface GoldenCase {
	readonly dialect: DialectId;
	readonly values: Readonly<Record<string, string>>;
}

declare function applyDialect(name: string, text: string): void;
declare function rawWithIssues(template: string): { raw: string };
declare const formValues: Record<string, string>;

const goldenDir = path.resolve(import.meta.dirname, '../golden');
const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

for (const name of readdirSync(goldenDir)) {
	const file = (base: string) => path.join(goldenDir, name, base);
	const read = (base: string) => readFileSync(file(base), 'utf8');
	const template = read('template.j2');
	const { dialect, values } = JSON.parse(read('case.json')) as GoldenCase;

	test(`legacy output matches golden/${name}`, async ({ page }) => {
		await page.goto(legacy);
		const output = await page.evaluate(
			(input) => {
				applyDialect(input.dialect, input.template);
				Object.assign(formValues, input.values);
				return rawWithIssues(input.template).raw;
			},
			{ template, dialect, values }
		);

		expect(output).toMatchSnapshot([name, 'output.txt']);
	});

	test(`engine output matches golden/${name}`, () => {
		const syntax = compileSyntax(dialects[dialect], defaultOutputSettings, markerLeader(template));
		const output = renderConfig(template, new Map(Object.entries(values)), syntax);

		// expected.txt records an intended difference from the legacy output.
		expect(output).toBe(read(existsSync(file('expected.txt')) ? 'expected.txt' : 'output.txt'));
	});
}
