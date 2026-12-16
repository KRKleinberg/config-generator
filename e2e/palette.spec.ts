import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;

const commands = [
	'File: Open File... Ctrl+O',
	'View: Show All Commands Ctrl+Shift+P',
	'View: Toggle Panel Ctrl+J',
	'View: Toggle Primary Side Bar Ctrl+B',
	'View: Toggle Secondary Side Bar Ctrl+Alt+B'
];

const input = (page: Page) => page.getByRole('combobox', { name: 'Search' });
const options = (page: Page) => page.getByRole('option');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(app);
});

test('Show All Commands lists every command with its keys', async ({ page }) => {
	for (const keys of ['F1', 'Control+Shift+P']) {
		await page.keyboard.press(keys);
		await expect(input(page)).toBeFocused();
		await expect(input(page)).toHaveValue('>');
		await expect(options(page)).toHaveText(commands);
		await page.keyboard.press('Escape');
		await expect(input(page)).toBeHidden();
	}
});

test('the search box opens an empty palette that lists its modes', async ({ page }) => {
	await button(page, 'Search').click();
	await expect(input(page)).toBeFocused();
	await expect(input(page)).toHaveValue('');
	await expect(input(page)).toHaveAttribute('aria-autocomplete', 'list');
	await expect(options(page)).toHaveText(['Show and Run Commands > Ctrl+Shift+P']);
	await page.keyboard.press('Enter');
	await expect(input(page)).toHaveValue('>');
	await expect(options(page)).toHaveText(commands);
	await page.keyboard.press('Backspace');
	await expect(options(page)).toHaveText(['Show and Run Commands > Ctrl+Shift+P']);
	await options(page).click();
	await expect(input(page)).toBeFocused();
	await expect(options(page)).toHaveText(commands);
});

test('text without > searches nothing yet', async ({ page }) => {
	await button(page, 'Search').click();
	await page.keyboard.type('panel');
	await expect(options(page)).toHaveCount(0);
	await expect(input(page)).toHaveAttribute('aria-expanded', 'false');
	await expect(page.getByText('No matching commands')).toBeHidden();
});

test('Show All Commands in an open Command Palette starts over with >', async ({ page }) => {
	await button(page, 'Search').click();
	await page.keyboard.type('panel');
	await page.keyboard.press('F1');
	await expect(input(page)).toHaveValue('>');
	await expect(options(page)).toHaveText(commands);
});

test('typing keeps the commands whose letters match in order', async ({ page }) => {
	await page.keyboard.press('F1');
	await page.keyboard.type('tpsb');
	await expect(options(page)).toHaveText(['View: Toggle Primary Side Bar Ctrl+B']);
	await expect(options(page).locator('.match')).toHaveText(['T', 'P', 'S', 'B']);
	await page.keyboard.type('x');
	await expect(options(page)).toHaveCount(0);
	await expect(page.getByText('No matching commands')).toBeVisible();
});

test('arrow keys pick a command and Enter runs it', async ({ page }) => {
	await page.keyboard.press('F1');
	await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	await expect(options(page).last()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	await expect(options(page).nth(3)).toHaveAttribute('aria-selected', 'true');
	await expect(input(page)).toHaveAttribute('aria-activedescendant', 'palette-option-3');
	await page.keyboard.press('Enter');
	await expect(input(page)).toBeHidden();
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'false');
});

test('arrow keys leave the caret alone when nothing is listed', async ({ page }) => {
	await page.keyboard.press('F1');
	await page.keyboard.type('zzz');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.type('!');
	await expect(input(page)).toHaveValue('>zzz!');
});

test('rows show the hand cursor, and the pointer selects text in the field', async ({ page }) => {
	await page.keyboard.press('F1');
	await expect(options(page).first()).toHaveCSS('cursor', 'pointer');
	await page.keyboard.type('primary');
	const box = await input(page).boundingBox();
	if (!box) throw new Error('The field is hidden');
	await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 1, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await page.keyboard.type('panel');
	await expect(input(page)).toHaveValue('panel');
});

test('holding Enter runs nothing more', async ({ page }) => {
	await page.keyboard.press('F1');
	await page.keyboard.type('primary');
	await page.keyboard.press('Enter');
	await button(page, 'Search').focus();
	for (let press = 0; press < 4; press++) await page.keyboard.down('Enter');
	await page.keyboard.up('Enter');
	await expect(input(page)).toHaveValue('');
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'false');

	await button(page, 'Panel').click();
	await page.keyboard.press('F1');
	await page.keyboard.type('primary');
	for (let press = 0; press < 4; press++) await page.keyboard.down('Enter');
	await page.keyboard.up('Enter');
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'true');
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
});

test('Enter runs only the chosen command, not the button focused before', async ({ page }) => {
	await button(page, 'Panel').click();
	await page.keyboard.press('F1');
	await page.keyboard.type('primary');
	await page.keyboard.press('Enter');
	await expect(button(page, 'Primary Side Bar')).toHaveAttribute('aria-pressed', 'false');
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
	await expect(button(page, 'Panel')).toBeFocused();

	await button(page, 'Search').click();
	await page.keyboard.type('>panel');
	await page.keyboard.press('Enter');
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'false');
	await expect(input(page)).toBeHidden();
});

test('clicking a command runs it', async ({ page }) => {
	await page.keyboard.press('F1');
	await options(page).filter({ hasText: 'Toggle Panel' }).click();
	await expect(input(page)).toBeHidden();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'true');
});

test('commands run from the palette come first, as recently used', async ({ page }) => {
	for (const name of ['Toggle Primary Side Bar', 'Toggle Panel']) {
		await page.keyboard.press('F1');
		await options(page).filter({ hasText: name }).click();
	}
	await page.keyboard.press('F1');
	await expect(options(page)).toHaveText([
		'View: Toggle Panel Ctrl+J recently used',
		'View: Toggle Primary Side Bar Ctrl+B',
		'File: Open File... Ctrl+O other commands',
		'View: Show All Commands Ctrl+Shift+P',
		'View: Toggle Secondary Side Bar Ctrl+Alt+B'
	]);
	await page.keyboard.type('sec');
	await expect(options(page)).toHaveText(['View: Toggle Secondary Side Bar Ctrl+Alt+B']);
});

test('a command run by its keys is not recently used', async ({ page }) => {
	await page.keyboard.press('Control+J');
	await page.keyboard.press('F1');
	await expect(options(page)).toHaveText(commands);
});

test('a right-click or a drag from the text field runs nothing', async ({ page }) => {
	await page.keyboard.press('F1');
	const panel = options(page).filter({ hasText: 'Toggle Panel' });
	await panel.click({ button: 'right' });
	const field = await input(page).boundingBox();
	const target = await panel.boundingBox();
	if (!field || !target) throw new Error('The palette is not shown.');
	await page.mouse.move(field.x + 40, field.y + field.height / 2);
	await page.mouse.down();
	await page.mouse.move(target.x + 40, target.y + target.height / 2);
	await page.mouse.up();
	await expect(input(page)).toBeFocused();
	await expect(button(page, 'Panel')).toHaveAttribute('aria-pressed', 'false');
});

test('a click inside the Command Palette keeps it open', async ({ page }) => {
	await page.keyboard.press('F1');
	await page.keyboard.type('zz');
	await page.getByText('No matching commands').click();
	await expect(input(page)).toBeFocused();
});

test('the Command Palette closes when focus leaves it', async ({ page }) => {
	await page.keyboard.press('F1');
	await page.keyboard.press('Tab');
	await expect(input(page)).toBeHidden();
	await page.keyboard.press('F1');
	await page.mouse.click(640, 600);
	await expect(input(page)).toBeHidden();
});
