import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { templateIssues } from '../src/engine/checks.ts';
import { dialects, type DialectId } from '../src/engine/dialect.ts';
import { renderConfig } from '../src/engine/render.ts';
import { compileSyntax, defaultOutputSettings, markerLeader } from '../src/engine/syntax.ts';
import { normalizeLineEndings } from '../src/engine/text.ts';
import type { PasteWarning } from '../src/engine/warnings.ts';

interface GoldenCase {
	readonly dialect: DialectId;
	readonly values: Readonly<Record<string, string>>;
}

// Globals of the legacy config-generator.html, reachable in page.evaluate.
declare function applyDialect(name: string, text: string): void;
declare function rawWithIssues(template: string): { raw: string; issues: PasteWarning[] };
declare function scanTemplateForErrors(text: string): string[];
declare const formValues: Record<string, string>;

const lines = (items: readonly string[]): string => items.map((item) => `${item}\n`).join('');
const listing = (warnings: readonly PasteWarning[]): string =>
	lines(warnings.map(({ line, message }) => `${String(line + 1)}: ${message}`));

const goldenDir = path.resolve(import.meta.dirname, '../golden');
const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

// Each folder in golden/ holds a case; other entries are ignored.
const cases = readdirSync(goldenDir, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map(({ name }) => name);

for (const name of cases) {
	const file = (base: string) => path.join(goldenDir, name, base);
	const read = (base: string) => normalizeLineEndings(readFileSync(file(base), 'utf8'));
	// An expected file records an intended difference from legacy.
	const golden = (legacyFile: string, expectedFile: string) =>
		read(existsSync(file(expectedFile)) ? expectedFile : legacyFile);
	// Playwright records a legacy result when it's missing or asked to update; otherwise it's read
	// like every golden file.
	const recorded = (actual: string, legacyFile: string) => {
		const { updateSnapshots } = test.info().config;
		const update = updateSnapshots === 'all' || updateSnapshots === 'changed';
		if (existsSync(file(legacyFile)) && !update) expect(actual).toBe(read(legacyFile));
		else expect(actual).toMatchSnapshot([name, legacyFile]);
	};
	// Each test reads the case itself, so a broken case fails only its own tests.
	const load = () => ({
		template: read('template.j2'),
		...(JSON.parse(read('case.json')) as GoldenCase)
	});

	test(`legacy matches golden/${name}`, async ({ page }) => {
		const { template, dialect, values } = load();
		await page.goto(legacy);
		const { raw, warnings, issues } = await page.evaluate(
			(input) => {
				applyDialect(input.dialect, input.template);
				Object.assign(formValues, input.values);
				const run = rawWithIssues(input.template);
				return {
					raw: run.raw,
					warnings: run.issues,
					issues: scanTemplateForErrors(input.template)
				};
			},
			{ template, dialect, values }
		);

		recorded(raw, 'output.txt');
		recorded(listing(warnings), 'warnings.txt');
		recorded(lines(issues), 'issues.txt');
	});

	test(`engine matches golden/${name}`, () => {
		const { template, dialect, values } = load();
		const syntax = compileSyntax(dialects[dialect], defaultOutputSettings, markerLeader(template));
		const { config, warnings } = renderConfig(template, new Map(Object.entries(values)), syntax);

		expect(config).toBe(golden('output.txt', 'expected.txt'));
		expect(listing(warnings)).toBe(golden('warnings.txt', 'expected-warnings.txt'));
		expect(lines(templateIssues(template))).toBe(golden('issues.txt', 'expected-issues.txt'));
	});
}
