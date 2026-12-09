import { expect, test } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;

test('the workbench fills a wide window without scrolling', async ({ page }) => {
	const size = { width: 1280, height: 800 };
	await page.setViewportSize(size);
	await page.goto(app);

	for (const part of [
		page.getByRole('banner'),
		page.getByRole('navigation', { name: 'Activity bar' }),
		page.getByRole('complementary', { name: 'Primary side bar' }),
		page.getByRole('main'),
		page.getByRole('region', { name: 'Panel' }),
		page.getByRole('complementary', { name: 'Secondary side bar' }),
		page.getByRole('contentinfo')
	]) {
		await expect(part).toBeVisible();
	}
	const statusBar = await page.getByRole('contentinfo').boundingBox();
	expect(statusBar?.width).toBe(size.width);
	expect(statusBar && statusBar.y + statusBar.height).toBe(size.height);
	await expect(page.locator('html')).toHaveJSProperty('scrollHeight', size.height);
	await expect(page.locator('html')).toHaveJSProperty('scrollWidth', size.width);
});
