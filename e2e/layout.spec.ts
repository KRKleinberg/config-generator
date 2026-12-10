import { expect, test, type Page } from '@playwright/test';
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

function sideBar(page: Page, name: 'Primary Side Bar' | 'Secondary Side Bar') {
	return {
		part: page.getByRole('complementary', { name, exact: true }),
		button: page.getByRole('button', { name, exact: true })
	};
}

test.describe('side bars that do not fit beside the config', () => {
	const narrow = { width: 1000, height: 800 };

	test('fold the least recently used first and come back when there is room', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();

		await page.setViewportSize(narrow);
		await expect(primary.part).toBeHidden();
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');
		await expect(secondary.part).toBeVisible();
		expect((await page.getByRole('main').boundingBox())?.width).toBeGreaterThanOrEqual(480);

		await page.setViewportSize(size);
		await expect(primary.part).toBeVisible();
		await expect(primary.button).toHaveAttribute('aria-pressed', 'true');
	});

	test('stay when used last', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await primary.part.click();

		await page.setViewportSize(narrow);
		await expect(primary.part).toBeVisible();
		await expect(secondary.part).toBeHidden();
	});

	test('swap when the folded one is opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await page.setViewportSize(narrow);
		await secondary.button.click();
		await expect(primary.part).toBeHidden();

		await primary.button.click();
		await expect(primary.part).toBeVisible();
		await expect(secondary.part).toBeHidden();
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'false');
	});

	test('come back when the other one closes', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await page.setViewportSize(narrow);
		await secondary.button.click();
		await expect(primary.part).toBeHidden();

		await secondary.button.click();
		await expect(secondary.part).toBeHidden();
		await expect(primary.part).toBeVisible();
	});
});

test.describe('parts that do not fit even alone', () => {
	const tiny = { width: 640, height: 800 };

	test('fold, and cover the config while opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const main = page.getByRole('main');
		await page.setViewportSize(tiny);
		await expect(primary.part).toBeHidden();
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');
		await expect(main).toHaveAccessibleName('Config');

		await primary.button.click();
		await expect(main).toHaveAccessibleName('Primary Side Bar');
		await expect(main).toBeFocused();

		await primary.button.click();
		await expect(main).toHaveAccessibleName('Config');
		await expect(primary.part).toBeHidden();
	});

	test('switch when the other side bar is opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await primary.button.click();
		await sideBar(page, 'Secondary Side Bar').button.click();

		await expect(page.getByRole('main')).toHaveAccessibleName('Secondary Side Bar');
		await expect(primary.part).toBeHidden();
	});

	test('give way to the config when the panel is opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await primary.button.click();
		await page.getByRole('button', { name: 'Panel', exact: true }).click();

		await expect(page.getByRole('main')).toHaveAccessibleName('Config');
		await expect(page.getByRole('region', { name: 'Panel', exact: true })).toBeVisible();
		await expect(primary.part).toBeHidden();
	});

	test('move beside the config when there is room', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await primary.button.click();

		await page.setViewportSize(size);
		await expect(page.getByRole('main')).toHaveAccessibleName('Config');
		await expect(primary.part).toBeVisible();
	});

	test('cover with the panel in a short window', async ({ page }) => {
		const button = page.getByRole('button', { name: 'Panel', exact: true });
		const main = page.getByRole('main');
		await page.setViewportSize({ width: 1280, height: 400 });
		await button.click();
		await expect(main).toHaveAccessibleName('Panel');

		await button.click();
		await expect(main).toHaveAccessibleName('Config');
		await expect(page.getByRole('region', { name: 'Panel', exact: true })).toBeHidden();
	});
});
