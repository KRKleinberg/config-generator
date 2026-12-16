import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;

const items = [
	'Command Palette... Ctrl+Shift+P',
	'Primary Side Bar Ctrl+B',
	'Secondary Side Bar Ctrl+Alt+B',
	'Panel Ctrl+J'
];

const file = (page: Page) => page.getByRole('menuitem', { name: 'File', exact: true });
const fileMenu = (page: Page) => page.getByRole('menu', { name: 'File' });
const view = (page: Page) => page.getByRole('menuitem', { name: 'View' });
const menu = (page: Page) => page.getByRole('menu', { name: 'View' });
const item = (page: Page, name: string) =>
	menu(page).getByRole(name === 'Command Palette...' ? 'menuitem' : 'menuitemcheckbox', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const underline = (page: Page) => view(page).locator('u');

test.beforeEach(async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(app);
});

test('View lists its commands with their keys, and checks the parts that show', async ({
	page
}) => {
	await view(page).click();
	await expect(view(page)).toHaveAttribute('aria-expanded', 'true');
	await expect(menu(page).locator('[role^="menuitem"]')).toHaveText(items);
	await expect(menu(page).getByRole('separator')).toHaveCount(1);
	await expect(item(page, 'Primary Side Bar')).toHaveAttribute('aria-checked', 'true');
	await expect(item(page, 'Secondary Side Bar')).toHaveAttribute('aria-checked', 'false');
	await expect(item(page, 'Panel')).toHaveAttribute('aria-checked', 'false');
	await expect(item(page, 'Panel')).toHaveAttribute('aria-keyshortcuts', 'Control+J');
	await expect(view(page)).toHaveAttribute('aria-keyshortcuts', 'Alt+V');
});

test('File lists Open File with its keys', async ({ page }) => {
	await file(page).click();
	await expect(fileMenu(page).locator('[role^="menuitem"]')).toHaveText(['Open File... Ctrl+O']);
	await expect(fileMenu(page).getByRole('menuitem')).toHaveAttribute(
		'aria-keyshortcuts',
		'Control+O'
	);
	await expect(file(page)).toHaveAttribute('aria-keyshortcuts', 'Alt+F');
});

test('View and its items show the hand cursor', async ({ page }) => {
	await expect(view(page)).toHaveCSS('cursor', 'pointer');
	await view(page).click();
	for (const name of ['Command Palette...', 'Primary Side Bar', 'Secondary Side Bar', 'Panel']) {
		await expect(item(page, name)).toHaveCSS('cursor', 'pointer');
	}
});

test('a shortcut pressed in the menu bar closes it and runs where focus was', async ({ page }) => {
	await button(page, 'Panel').focus();
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('Control+J');
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toBeFocused();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
	await view(page).click();
	await expect(item(page, 'Panel')).toHaveAttribute('aria-checked', 'true');
});

test('focus goes back where it was after a detour through the Command Palette', async ({
	page
}) => {
	const input = page.getByRole('combobox', { name: 'Search' });
	await button(page, 'Panel').focus();
	for (const keys of [
		['F10', 'F1'],
		['Alt+V', 'F1']
	]) {
		for (const key of keys) await page.keyboard.press(key);
		await expect(input).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(button(page, 'Panel')).toBeFocused();
	}
	await page.keyboard.press('F1');
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'false');
	await expect(button(page, 'Panel')).toBeFocused();
});

test('focus goes back where it was after a switch to another window and back', async ({
	page,
	context
}) => {
	const cdp = await context.newCDPSession(page);
	await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
	await button(page, 'Panel').focus();
	for (const [key, title] of [
		['F10', file(page)],
		['Alt+V', view(page)]
	] as const) {
		await page.keyboard.press(key);
		const other = await context.newPage();
		await expect.poll(() => page.evaluate('document.hasFocus()')).toBe(false);
		await page.bringToFront();
		await other.close();
		await expect(page.getByRole('menu')).toHaveCount(0);
		await expect(title).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(button(page, 'Panel')).toBeFocused();
	}
});

test('clicking an item runs it, closes the menu and puts focus back', async ({ page }) => {
	await button(page, 'Panel').focus();
	await view(page).click();
	await item(page, 'Primary Side Bar').click();
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'false');
	await expect(button(page, 'Panel')).toBeFocused();
	await expect(view(page)).toHaveAttribute('aria-expanded', 'false');
});

test('pressing View, dragging to an item and letting go runs it', async ({ page }) => {
	const title = await view(page).boundingBox();
	if (!title) throw new Error('The menu bar is hidden.');
	await page.mouse.move(title.x + 10, title.y + 10);
	await page.mouse.down();
	const target = await item(page, 'Panel').boundingBox();
	if (!target) throw new Error('The menu is hidden.');
	await page.mouse.move(target.x + 40, target.y + target.height / 2, { steps: 5 });
	await expect(item(page, 'Panel')).toBeFocused();
	await page.mouse.up();
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
});

test('clicking View again, or anywhere else, closes the menu', async ({ page }) => {
	await view(page).click();
	await view(page).click();
	await expect(menu(page)).toBeHidden();

	await view(page).click();
	await page.mouse.click(640, 400);
	await expect(menu(page)).toBeHidden();

	await view(page).click();
	await button(page, 'Panel').click();
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
});

test('pressing a sash closes the menu and puts focus back', async ({ page }) => {
	await button(page, 'Panel').focus();
	await page.keyboard.press('Alt+V');
	const side = await page.getByRole('complementary', { name: 'Primary Side Bar' }).boundingBox();
	if (!side) throw new Error('The primary side bar is hidden.');
	await page.mouse.move(side.x + side.width + 2, side.y + 200);
	await page.mouse.down();
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toBeFocused();
	await page.mouse.up();
});

test('right-clicking the menu bar shows no browser menu', async ({ page }) => {
	await page.evaluate(
		"window.shown = []; window.addEventListener('contextmenu', (event) => window.shown.push(!event.defaultPrevented))"
	);
	await view(page).click({ button: 'right' });
	await view(page).click();
	await view(page).click({ button: 'right' });
	await item(page, 'Panel').click({ button: 'right' });
	expect(await page.evaluate('window.shown')).toEqual([false, false, false]);
});

test('right and middle clicks on an item run nothing', async ({ page }) => {
	await view(page).click();
	await item(page, 'Panel').click({ button: 'right' });
	await item(page, 'Panel').click({ button: 'middle' });
	await expect(menu(page)).toBeVisible();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'false');
});

test('the item under the pointer is picked, and none once it leaves the menu', async ({ page }) => {
	await view(page).click();
	await expect(menu(page)).toBeFocused();
	await item(page, 'Panel').hover();
	await expect(item(page, 'Panel')).toBeFocused();
	await page.mouse.move(800, 500);
	await expect(menu(page)).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, 'Command Palette...')).toBeFocused();
});

test('Alt+V opens View at its first item, and the arrow keys, Home and End move', async ({
	page
}) => {
	await page.keyboard.press('Alt+V');
	await expect(item(page, 'Command Palette...')).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(item(page, 'Panel')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, 'Command Palette...')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(item(page, 'Primary Side Bar')).toBeFocused();
	await page.keyboard.press('End');
	await expect(item(page, 'Panel')).toBeFocused();
	await page.keyboard.press('Home');
	await expect(item(page, 'Command Palette...')).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Search')).toBeFocused();
});

test('Enter or Space runs the item and puts focus back', async ({ page }) => {
	await button(page, 'Panel').focus();
	for (const key of ['Enter', 'Space']) {
		await page.keyboard.press('Alt+V');
		await page.keyboard.press('End');
		await page.keyboard.press(key);
		await expect(menu(page)).toBeHidden();
		await expect(button(page, 'Panel')).toBeFocused();
	}
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('region', { name: 'Panel' })).toBeHidden();
});

test('holding Enter or Space on an item runs it once', async ({ page }) => {
	await button(page, 'Panel').focus();
	for (const [key, pressed] of [
		['Enter', 'true'],
		[' ', 'false']
	] as const) {
		await page.keyboard.press('Alt+V');
		await page.keyboard.press('End');
		for (let press = 0; press < 4; press++) await page.keyboard.down(key);
		await page.keyboard.up(key);
		await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', pressed);
	}
});

test('holding the key that ran an item or closed the menu does nothing more', async ({ page }) => {
	const input = page.getByRole('combobox', { name: 'Search' });
	for (const key of [' ', 'c']) {
		await page.keyboard.press('Alt+V');
		for (let press = 0; press < 4; press++) await page.keyboard.down(key);
		await page.keyboard.up(key);
		await expect(input).toHaveValue('>');
		await page.keyboard.press('Escape');
	}
	await page.keyboard.press('Alt+V');
	for (let press = 0; press < 4; press++) await page.keyboard.down('Escape');
	await page.keyboard.up('Escape');
	await expect(menu(page)).toBeHidden();
	await expect(view(page)).toBeFocused();
});

test("an item's underlined letter runs it, with or without Alt", async ({ page }) => {
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('a');
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('Alt+S');
	await expect(button(page, 'Secondary Side Bar')).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('x');
	await expect(menu(page)).toBeVisible();
});

test('Command Palette... opens the palette, which puts focus back once closed', async ({
	page
}) => {
	await button(page, 'Panel').focus();
	await view(page).click();
	await item(page, 'Command Palette...').click();
	const input = page.getByRole('combobox', { name: 'Search' });
	await expect(input).toBeFocused();
	await expect(input).toHaveValue('>');
	await page.keyboard.press('Escape');
	await expect(button(page, 'Panel')).toBeFocused();
});

test('Esc closes the menu, and a second Esc leaves the menu bar', async ({ page }) => {
	await button(page, 'Panel').focus();
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await expect(view(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(button(page, 'Panel')).toBeFocused();
});

test('Alt or F10 moves focus to the menu bar, and again back', async ({ page }) => {
	await button(page, 'Panel').focus();
	for (const key of ['Alt', 'F10']) {
		await page.keyboard.press(key);
		await expect(file(page)).toBeFocused();
		await expect(fileMenu(page)).toBeHidden();
		await page.keyboard.press(key);
		await expect(button(page, 'Panel')).toBeFocused();
	}
	await page.keyboard.press('Alt');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowUp');
	await expect(item(page, 'Panel')).toBeFocused();
	await page.keyboard.press('Alt');
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toBeFocused();
	await page.keyboard.press('F10');
	await page.keyboard.press('v');
	await expect(item(page, 'Command Palette...')).toBeFocused();
});

test('Alt pressed with another key or a click leaves focus alone', async ({ page }) => {
	await button(page, 'Panel').focus();
	await page.keyboard.press('Control+Alt+B');
	await expect(button(page, 'Panel')).toBeFocused();
	await page.keyboard.down('Alt');
	await page.mouse.click(640, 400);
	await page.keyboard.up('Alt');
	await expect(view(page)).not.toBeFocused();
	await page.keyboard.down('Alt');
	await page.evaluate("window.dispatchEvent(new Event('blur'))");
	await page.keyboard.up('Alt');
	await expect(view(page)).not.toBeFocused();
});

test('letters are underlined while Alt is held or keys are used in the menu bar', async ({
	page
}) => {
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'none');
	await page.keyboard.down('Alt');
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'underline');
	await page.keyboard.up('Alt');
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'underline');
	await page.mouse.click(640, 400);
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'none');
	await view(page).click();
	await page.keyboard.press('Shift');
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'none');
	await page.keyboard.press('ArrowDown');
	await expect(underline(page)).toHaveCSS('text-decoration-line', 'underline');
});

test('in a short window the menu stays under View and scrolls', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 100 });
	await page.keyboard.press('Alt+V');
	await page.keyboard.press('End');
	await expect(item(page, 'Panel')).toBeInViewport({ ratio: 1 });
	const title = await view(page).boundingBox();
	const box = await menu(page).boundingBox();
	if (!title || !box) throw new Error('The menu is hidden.');
	expect(box.y).toBeGreaterThanOrEqual(title.y + title.height);
	expect(box.y + box.height).toBeLessThanOrEqual(100);
});

test('Tab reaches the menu bar before Search, and Enter opens File', async ({ page }) => {
	await page.keyboard.press('Tab');
	await expect(file(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(fileMenu(page).getByRole('menuitem')).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(fileMenu(page)).toBeHidden();
	await expect(file(page)).not.toBeFocused();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(button(page, 'Search')).toBeFocused();
});

test('a click from assistive technology opens the menu and runs an item', async ({ page }) => {
	await view(page).dispatchEvent('click');
	await expect(item(page, 'Command Palette...')).toBeFocused();
	await item(page, 'Panel').dispatchEvent('click');
	await expect(menu(page)).toBeHidden();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
});

test.describe('on macOS', () => {
	test.use({
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
	});

	test('menus open from Tab, with keys written as macOS does', async ({ page }) => {
		await page.keyboard.press('Tab');
		await page.keyboard.press('Enter');
		await expect(fileMenu(page).getByRole('menuitem')).toBeFocused();
		await expect(fileMenu(page).locator('.keys')).toHaveText(['⌘O']);
		await page.keyboard.press('ArrowRight');
		await expect(item(page, 'Command Palette...')).toBeFocused();
		await expect(menu(page).locator('.keys')).toHaveText(['⇧⌘P', '⌘B', '⌥⌘B', '⌘J']);
	});

	test('Alt, F10 and letters do nothing, and nothing is underlined', async ({ page }) => {
		await expect(view(page)).not.toHaveAttribute('aria-keyshortcuts');
		for (const key of ['Alt', 'F10', 'Alt+V']) {
			await page.keyboard.press(key);
			await expect(view(page)).not.toBeFocused();
			await expect(menu(page)).toBeHidden();
		}
		await page.keyboard.down('Alt');
		await expect(underline(page)).toHaveCSS('text-decoration-line', 'none');
		await page.keyboard.up('Alt');
		await view(page).click();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('a');
		await expect(menu(page)).toBeVisible();
		await expect(underline(page)).toHaveCSS('text-decoration-line', 'none');
	});
});
