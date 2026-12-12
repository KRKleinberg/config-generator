import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;

const glass = { background: /\/ 0\.4\)$/, filter: 'blur(8px) saturate(2)' };
// No alpha, in either form a computed color takes.
const solid = { background: /^(?:rgb\(|color\(srgb [\d. ]+\)$)/, filter: 'none' };

async function expectOverlays(page: Page, look: typeof glass) {
	const expectLook = async (overlay: Locator) => {
		await expect(overlay).toHaveCSS('background-color', look.background);
		await expect(overlay).toHaveCSS('backdrop-filter', look.filter);
		await expect(overlay).toHaveCSS('border-top-width', '1px');
	};
	await page.getByRole('menuitem', { name: 'View' }).click();
	await expectLook(page.getByRole('menu', { name: 'View' }));
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+Shift+P');
	await expectLook(page.getByRole('dialog', { name: 'Command Palette' }));
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Panel', exact: true }).hover();
	await expectLook(page.getByText('Toggle Panel (Ctrl+J)'));
}

test.beforeEach(async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(app);
});

test('menus, the Command Palette and tooltips show what is under them, blurred', async ({
	page
}) => {
	await expectOverlays(page, glass);
});

test('overlays are solid when less transparency is asked for', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setEmulatedMedia', {
		features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }]
	});
	await expectOverlays(page, solid);
});

test('overlays are solid in forced colors', async ({ page }) => {
	await page.emulateMedia({ forcedColors: 'active' });
	await expectOverlays(page, solid);
});

test('an open menu joins its title as a tab', async ({ page }) => {
	const title = page.getByRole('menuitem', { name: 'View' });
	const menu = page.getByRole('menu', { name: 'View' });
	await title.click();
	await expect(title).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(menu).toHaveCSS('border-top-left-radius', '0px');
	const outline =
		"getComputedStyle(document.querySelector('[role=menubar] [aria-expanded=true]'), '::before')";
	expect(await page.evaluate(`${outline}.borderTopWidth`)).toBe('1px');
	const titleBox = await title.boundingBox();
	const menuBox = await menu.boundingBox();
	if (!titleBox || !menuBox) throw new Error('The title or its menu is hidden');
	expect(menuBox.x).toBe(titleBox.x);
	expect(menuBox.y).toBe(titleBox.y + titleBox.height);
});

test('an open menu joins its title only where it opens exactly under it', async ({ page }) => {
	const title = page.getByRole('menuitem', { name: 'View' });
	const menu = page.getByRole('menu', { name: 'View' });
	// Narrow windows push the menu left until it opens from the title's right edge instead.
	for (let width = 300; width <= 330; width++) {
		await page.setViewportSize({ width, height: 600 });
		await title.click();
		const under = (await menu.boundingBox())?.x === (await title.boundingBox())?.x;
		await expect(menu).toHaveCSS('border-top-left-radius', under ? '0px' : /^[1-9]/);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
	}
});

test('text on the highlighted row is full strength', async ({ page }) => {
	const text = 'rgb(225, 228, 232)';
	const muted = 'rgb(149, 157, 165)';
	await page.getByRole('menuitem', { name: 'View' }).click();
	await page.keyboard.press('ArrowDown');
	const items = page.getByRole('menu', { name: 'View' }).locator('[aria-keyshortcuts]');
	await expect(items.nth(0).getByText('Ctrl+Shift+P')).toHaveCSS('color', text);
	await expect(items.nth(1).getByText('Ctrl+B')).toHaveCSS('color', muted);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');

	await page.keyboard.press('Control+Shift+P');
	const options = page.getByRole('option');
	await expect(options.nth(0).locator('kbd').first()).toHaveCSS('color', text);
	await expect(options.nth(1).locator('kbd').first()).toHaveCSS('color', muted);
});
