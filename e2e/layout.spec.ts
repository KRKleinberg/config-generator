import { expect, test } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;
const size = { width: 1280, height: 800 };

const parts = [
	{ name: 'Primary Side Bar', role: 'complementary', shown: true },
	{ name: 'Panel', role: 'region', shown: false },
	{ name: 'Secondary Side Bar', role: 'complementary', shown: false }
] as const;

test.beforeEach(async ({ page }) => {
	await page.setViewportSize(size);
	await page.goto(app);
});

test('opens with only the primary side bar shown', async ({ page }) => {
	for (const { name, role, shown } of parts) {
		const button = page.getByRole('button', { name, exact: true });
		await expect(button).toHaveAttribute('aria-pressed', String(shown));
		await expect(page.getByRole(role, { name, exact: true })).toBeVisible({ visible: shown });
	}
});

test('each layout button shows and hides its part', async ({ page }) => {
	for (const { name, role, shown } of parts) {
		const button = page.getByRole('button', { name, exact: true });
		const part = page.getByRole(role, { name, exact: true });
		for (const visible of [!shown, shown]) {
			await button.click();
			await expect(button).toHaveAttribute('aria-pressed', String(visible));
			await expect(part).toBeVisible({ visible });
		}
	}
});

test('the workbench fills a wide window without scrolling', async ({ page }) => {
	for (const { name, shown } of parts) {
		if (!shown) await page.getByRole('button', { name, exact: true }).click();
	}

	for (const part of [
		page.getByRole('banner'),
		page.getByRole('navigation', { name: 'Activity Bar' }),
		page.getByRole('complementary', { name: 'Primary Side Bar' }),
		page.getByRole('main'),
		page.getByRole('region', { name: 'Panel' }),
		page.getByRole('complementary', { name: 'Secondary Side Bar' }),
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
