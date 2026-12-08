import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

interface GoldenCase {
	readonly dialect: string;
	readonly values: Readonly<Record<string, string>>;
}

declare function applyDialect(name: string, text: string): void;
declare function rawWithIssues(template: string): { raw: string };
declare const formValues: Record<string, string>;

const goldenDir = path.resolve(import.meta.dirname, '../golden');
const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

for (const name of readdirSync(goldenDir)) {
	test(`legacy output matches golden/${name}`, async ({ page }) => {
		const read = (file: string) => readFileSync(path.join(goldenDir, name, file), 'utf8');
		const template = read('template.j2');
		const { dialect, values } = JSON.parse(read('case.json')) as GoldenCase;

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
}
