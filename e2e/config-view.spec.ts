import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = (file: string) =>
	pathToFileURL(path.resolve(import.meta.dirname, '../dist', file)).href;
const template = path.resolve(import.meta.dirname, '../golden/ios-values/template.j2');

const configView = (page: Page) => page.getByRole('textbox', { name: 'Config' });
const lines = (page: Page) => page.locator('.cm-line');
const numbers = (page: Page) =>
	page.locator('.cm-lineNumbers .cm-gutterElement').filter({ visible: true });
const selection = (page: Page) => page.locator('.selection');
const tab = (page: Page) => page.getByRole('tab');

interface TextFile {
	readonly name: string;
	readonly text: string;
}

// Picks a file in the file picker that the given action opens, Ctrl+O by default.
async function open(page: Page, file: string | TextFile, action?: () => Promise<void>) {
	const chooser = page.waitForEvent('filechooser');
	await (action ? action() : page.keyboard.press('Control+O'));
	const buffer = typeof file === 'string' ? file : { ...file, mimeType: 'text/plain' };
	await (
		await chooser
	).setFiles(
		typeof buffer === 'string'
			? buffer
			: { name: buffer.name, mimeType: buffer.mimeType, buffer: Buffer.from(buffer.text) }
	);
	await expect(tab(page)).toHaveText(typeof file === 'string' ? path.basename(file) : file.name);
}

// Gives another page the focus, as a switch to another window does.
async function leaveWindow(page: Page, context: BrowserContext) {
	const cdp = await context.newCDPSession(page);
	await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
	const other = await context.newPage();
	await expect.poll(() => page.evaluate('document.hasFocus()')).toBe(false);
	return other;
}

async function copied(page: Page) {
	await page.keyboard.press('Control+C');
	return page.evaluate('navigator.clipboard.readText()');
}

test.beforeEach(async ({ page, context }) => {
	// A file picker listener added only just before a key press can miss the picker.
	page.on('filechooser', () => undefined);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(dist('config-generator.html'));
});

test('the empty view says how to open a file and show all commands', async ({ page }) => {
	const main = page.getByRole('main', { name: 'Config' });
	await expect(main.getByRole('term')).toHaveText(['Open File', 'Show All Commands']);
	await expect(main.getByRole('definition')).toHaveText(['Ctrl+O', 'Ctrl+Shift+P']);
	await expect(tab(page)).toHaveCount(0);
});

test('Ctrl+O opens a template and shows its config, read-only, under the file name', async ({
	page
}) => {
	const config = [
		'hostname {{ HOSTNAME | upper }}',
		'ip domain name example.net',
		'!',
		'interface {{ UPLINK }}',
		' description {{ UPLINK_DESC | trim }}',
		" switchport trunk allowed vlan {{ [DATA_VLAN, VOICE_VLAN, MGMT_VLAN] | join(',') }}",
		'!',
		'snmp-server location {{ SITE | lower }}',
		'username admin secret {{ ADMIN_SECRET }}',
		'ntp server {{ NTP_SERVER }}'
	];
	await open(page, template);
	await expect(tab(page)).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByRole('tabpanel', { name: 'template.j2' })).toBeVisible();
	await expect(page.getByRole('term')).toHaveCount(0);
	await expect(lines(page)).toHaveText(config);
	await expect(numbers(page)).toHaveText(config.map((_, index) => String(index + 1)));
	await expect(configView(page)).toBeFocused();
	await expect(configView(page)).toHaveAttribute('aria-readonly', 'true');
	await page.keyboard.type('x');
	await page.keyboard.press('Enter');
	await page.keyboard.press('Backspace');
	await expect(lines(page)).toHaveText(config);
});

test('File > Open File... and the Command Palette open a file too, which replaces the last', async ({
	page
}) => {
	await open(page, { name: 'menu.txt', text: 'from the menu' }, async () => {
		await page.getByRole('menuitem', { name: 'File', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Open File...' }).click();
	});
	await expect(lines(page)).toHaveText(['from the menu']);
	await open(page, { name: 'palette.txt', text: 'from the palette' }, async () => {
		await page.keyboard.press('F1');
		await page.keyboard.type('open file');
		await page.keyboard.press('Enter');
	});
	await expect(tab(page)).toHaveCount(1);
	await expect(lines(page)).toHaveText(['from the palette']);
});

test('Ctrl+A selects the whole config, and copy gives exactly its text', async ({ page }) => {
	const text = 'network:\n  version: 2\n\nend';
	await open(page, { name: 'a.yaml', text });
	await page.keyboard.press('Control+A');
	expect(await copied(page)).toBe(text);
});

test('copy with nothing selected copies the current line; Shift+Up and Shift+Down select whole lines', async ({
	page
}) => {
	await open(page, { name: 'a.txt', text: 'one\ntwo\nthree\nfour' });
	await lines(page).nth(1).click();
	expect(await copied(page)).toBe('two');
	await page.keyboard.press('Shift+ArrowDown');
	expect(await copied(page)).toBe('two\n');
	await page.keyboard.press('Shift+ArrowDown');
	expect(await copied(page)).toBe('two\nthree\n');
	await page.keyboard.press('Shift+ArrowUp');
	await page.keyboard.press('Shift+ArrowUp');
	expect(await copied(page)).toBe('one\ntwo\n');
	await page.keyboard.press('Shift+ArrowRight');
	expect(await copied(page)).toBe('ne\ntwo\n');
	await page.keyboard.press('Escape');
	await expect(selection(page)).toHaveCount(0);
	await expect(numbers(page).nth(0)).toHaveClass(/current-line-number/);
});

test('the selection stops at each line end, and a selected line break shows as a sliver', async ({
	page
}) => {
	await open(page, { name: 'a.txt', text: 'short\na much longer line\n\nend' });
	await lines(page).first().click();
	for (let press = 0; press < 3; press++) await page.keyboard.press('Shift+ArrowDown');
	await expect(selection(page)).toHaveCount(3);
	const widths = await Promise.all(
		[0, 1, 2].map(async (index) => (await selection(page).nth(index).boundingBox())?.width ?? 0)
	);
	const half = widths[2] ?? 0;
	expect(half).toBeGreaterThan(0);
	expect(widths[0]).toBeCloseTo(half * 11, 0);
	expect(widths[1]).toBeCloseTo(half * 37, 0);
});

test('a long line wraps under its own indent, with one number for the whole line', async ({
	page
}) => {
	await page.setViewportSize({ width: 820, height: 700 });
	await open(page, { name: 'a.yaml', text: `top:\n    ${'word '.repeat(40).trim()}\nend` });
	await expect(numbers(page)).toHaveText(['1', '2', '3']);
	// The left edge of each screen row of the wrapped line, from the line's own left edge.
	const rows = await page.evaluate<{ char: number; indents: number[] }>(`(() => {
		const line = document.querySelector('.config-view').shadowRoot.querySelectorAll('.cm-line')[1];
		const range = document.createRange();
		range.selectNodeContents(line);
		const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
		const starts = new Map();
		for (const rect of rects) starts.set(rect.top, Math.min(starts.get(rect.top) ?? rect.left, rect.left));
		const left = line.getBoundingClientRect().left;
		return { char: rects[0].width / 4, indents: [...starts.values()].map((start) => start - left) };
	})()`);
	expect(rows.indents.length).toBeGreaterThan(1);
	expect(rows.indents[0]).toBeCloseTo(0, 0);
	for (const indent of rows.indents.slice(1)) expect(indent).toBeCloseTo(rows.char * 4, 0);
});

test('the current line shows while the view has focus, with no caret', async ({ page }) => {
	const band = 'rgba(110, 118, 129, 0.15)';
	const text = 'rgb(225, 228, 232)';
	const lineNumber = 'rgb(110, 118, 129)';
	await open(page, { name: 'a.txt', text: 'one\ntwo\nthree' });
	await lines(page).nth(1).click();
	await expect(configView(page)).toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)');
	await expect(page.locator('.cm-cursor')).toHaveCount(0);
	await expect(lines(page).nth(1)).toHaveCSS('background-color', band);
	await expect(numbers(page).nth(1)).toHaveCSS('color', text);
	await expect(numbers(page).nth(0)).toHaveCSS('color', lineNumber);
	await page.keyboard.press('Shift+ArrowDown');
	await expect(lines(page).nth(1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await page.keyboard.press('Escape');
	await tab(page).click();
	await expect(lines(page).nth(1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(numbers(page).nth(1)).toHaveCSS('color', lineNumber);
});

test('the click that brings the window back keeps the selection', async ({ page, context }) => {
	await open(page, { name: 'a.txt', text: 'one\ntwo\nthree\nfour' });
	await lines(page).first().click();
	await page.keyboard.press('Shift+ArrowDown');
	await page.keyboard.press('Shift+ArrowDown');
	const target = await lines(page).nth(3).boundingBox();
	if (!target) throw new Error('The config is not shown.');
	const other = await leaveWindow(page, context);
	await page.mouse.click(target.x + 10, target.y + target.height / 2);
	await expect(selection(page)).toHaveCount(2);
	await page.bringToFront();
	await other.close();
	expect(await copied(page)).toBe('one\ntwo\n');
	await page.mouse.click(target.x + 10, target.y + target.height / 2);
	await expect(selection(page)).toHaveCount(0);
});

test('with nothing selected, the click that brings the window back moves to its line', async ({
	page,
	context
}) => {
	await open(page, { name: 'a.txt', text: 'one\ntwo\nthree\nfour' });
	await lines(page).nth(1).click();
	const target = await lines(page).nth(3).boundingBox();
	if (!target) throw new Error('The config is not shown.');
	const other = await leaveWindow(page, context);
	await page.mouse.click(target.x + 10, target.y + target.height / 2);
	await page.bringToFront();
	await other.close();
	await expect(numbers(page).nth(3)).toHaveClass(/current-line-number/);
});

test('the menu bar gives focus back to the config, with its selection', async ({ page }) => {
	await open(page, { name: 'a.txt', text: 'one\ntwo\nthree' });
	await lines(page).first().click();
	await page.keyboard.press('Shift+ArrowDown');
	for (const keys of [
		['F10', 'Escape'],
		['Alt', 'Alt'],
		['Alt+V', 'Escape', 'Escape']
	]) {
		for (const key of keys) await page.keyboard.press(key);
		await expect(configView(page)).toBeFocused();
	}
	await page.getByRole('menuitem', { name: 'View' }).click();
	await page.getByRole('menuitemcheckbox', { name: 'Panel' }).click();
	await expect(configView(page)).toBeFocused();
	expect(await copied(page)).toBe('one\n');
});

test('a long file name ends in an ellipsis inside the card', async ({ page }) => {
	await open(page, { name: `${'a-long-template-name-'.repeat(10)}.j2`, text: 'one' });
	const card = await page.getByRole('main', { name: 'Config' }).boundingBox();
	const name = await tab(page).locator('span').boundingBox();
	if (!card || !name) throw new Error('The tab is not shown.');
	expect(name.x + name.width).toBeLessThanOrEqual(card.x + card.width);
	await expect(tab(page).locator('span')).toHaveCSS('text-overflow', 'ellipsis');
});

test('a file opened while a side bar covers the config shows, and the side bar closes', async ({
	page
}) => {
	await page.setViewportSize({ width: 640, height: 800 });
	const primary = page.getByRole('button', { name: 'Primary Side Bar', exact: true });
	await primary.click();
	await expect(page.getByRole('main')).toHaveAccessibleName('Primary Side Bar');
	await open(page, { name: 'a.txt', text: 'one' });
	await expect(page.getByRole('main')).toHaveAccessibleName('Config');
	await expect(primary).toHaveAttribute('aria-pressed', 'false');
	await expect(configView(page)).toBeFocused();
});

test('the config scrolls on until its last line reaches the top', async ({ page }) => {
	const text = Array.from({ length: 200 }, (_, index) => `line ${String(index + 1)}`).join('\n');
	await open(page, { name: 'a.txt', text });
	const scroller = page.locator('.cm-scroller');
	await scroller.hover();
	await page.mouse.wheel(0, 10000);
	await expect(scroller).toHaveClass(/scrolling/);
	await expect(lines(page).last()).toHaveText('line 200');
	const top = (await scroller.boundingBox())?.y ?? 0;
	const last = (await lines(page).last().boundingBox())?.y ?? Infinity;
	expect(last - top).toBeGreaterThanOrEqual(0);
	expect(last - top).toBeLessThan(19);
	await expect(scroller).not.toHaveClass(/scrolling/, { timeout: 3000 });
});

for (const file of ['config-generator.html', 'config-generator-readable.html']) {
	test(`${file} shows a config, styled, under its CSP`, async ({ page }) => {
		const errors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text());
		});
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(dist(file));
		await open(page, template);
		await expect(lines(page).first()).toHaveCSS(
			'font-family',
			'"Cascadia Mono", Consolas, monospace'
		);
		const sheets = "document.querySelector('.config-view').shadowRoot.adoptedStyleSheets.length";
		expect(await page.evaluate(sheets)).toBeGreaterThan(0);
		expect(errors).toEqual([]);
	});
}
