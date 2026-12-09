import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dialects, type DialectId } from '../src/engine/dialect.ts';
import { renderConfig } from '../src/engine/render.ts';
import { compileSyntax, defaultOutputSettings, markerLeader } from '../src/engine/syntax.ts';
import type { PasteWarning } from '../src/engine/warnings.ts';

interface GoldenCase {
	readonly dialect: DialectId;
	readonly values: Readonly<Record<string, string>>;
}

declare function applyDialect(name: string, text: string): void;
declare function rawWithIssues(template: string): { raw: string; issues: PasteWarning[] };
declare const formValues: Record<string, string>;

const listing = (warnings: readonly PasteWarning[]): string =>
	warnings.map(({ line, message }) => `${String(line + 1)}: ${message}\n`).join('');

const goldenDir = path.resolve(import.meta.dirname, '../golden');
const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

for (const name of readdirSync(goldenDir)) {
	const file = (base: string) => path.join(goldenDir, name, base);
	const read = (base: string) => readFileSync(file(base), 'utf8');
	// An expected file records an intended difference from legacy.
	const golden = (legacyFile: string, expectedFile: string) =>
		read(existsSync(file(expectedFile)) ? expectedFile : legacyFile);
	const template = read('template.j2');
	const { dialect, values } = JSON.parse(read('case.json')) as GoldenCase;

	test(`legacy output and warnings match golden/${name}`, async ({ page }) => {
		await page.goto(legacy);
		const { raw, issues } = await page.evaluate(
			(input) => {
				applyDialect(input.dialect, input.template);
				Object.assign(formValues, input.values);
				return rawWithIssues(input.template);
			},
			{ template, dialect, values }
		);

		expect(raw).toMatchSnapshot([name, 'output.txt']);
		expect(listing(issues)).toMatchSnapshot([name, 'warnings.txt']);
	});

	test(`engine output and warnings match golden/${name}`, () => {
		const syntax = compileSyntax(dialects[dialect], defaultOutputSettings, markerLeader(template));
		const { config, warnings } = renderConfig(template, new Map(Object.entries(values)), syntax);

		expect(config).toBe(golden('output.txt', 'expected.txt'));
		expect(listing(warnings)).toBe(golden('warnings.txt', 'expected-warnings.txt'));
	});
}
