import { expect, test } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

for (const file of ['config-generator.html', 'config-generator-readable.html']) {
	const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist', file)).href;

	test(`${file} runs offline under its CSP`, async ({ page }) => {
		const errors: string[] = [];
		const requests: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text());
		});
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('request', (request) => {
			if (request.url() !== app) requests.push(request.url());
		});

		await page.goto(app);

		await expect(page.getByRole('heading', { name: 'Config Generator' })).toBeVisible();
		await expect(page.locator('head > link[rel="icon"]')).toHaveAttribute(
			'href',
			/^data:image\/x-icon;base64,/
		);
		await expect(page.getByRole('banner').locator('img')).toHaveJSProperty('naturalWidth', 16);
		await expect(page.locator('head > meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
			'content',
			/^default-src 'none';.*require-trusted-types-for 'script'/
		);
		expect(errors).toEqual([]);
		expect(requests).toEqual([]);
	});

	test(`${file} keeps hidden="until-found" content findable`, async ({ page }) => {
		await page.goto(app);

		await page.evaluate(
			"document.body.append(Object.assign(document.createElement('div'), { id: 'findable', hidden: 'until-found' }))"
		);

		const findable = page.locator('#findable');
		await expect(findable).toHaveAttribute('hidden', 'until-found');
		await expect(findable).toHaveCSS('display', 'block');
		await expect(findable).toHaveCSS('content-visibility', 'hidden');
	});
}
