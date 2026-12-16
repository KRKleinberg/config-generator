import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = pathToFileURL(path.resolve(import.meta.dirname, '../dist/config-generator.html')).href;
const size = { width: 1280, height: 800 };

const parts = [
	{ name: 'Primary Side Bar', role: 'complementary', shown: true, keys: 'Control+B' },
	{ name: 'Panel', role: 'region', shown: false, keys: 'Control+J' },
	{ name: 'Secondary Side Bar', role: 'complementary', shown: false, keys: 'Control+Alt+B' }
] as const;

test.beforeEach(async ({ page }) => {
	await page.setViewportSize(size);
	await page.goto(app);
});

test('opens with only the primary side bar shown', async ({ page }) => {
	for (const { name, role, shown } of parts) {
		const button = page.getByRole('button', { name, exact: true });
		await expect(button).toHaveAttribute('aria-pressed', String(shown));
		await expectShown(page.getByRole(role, { name, exact: true, includeHidden: true }), shown);
	}
});

test('labels cannot be selected, with the keyboard or the pointer', async ({ page }) => {
	await page.keyboard.press('Control+A');
	expect(await page.evaluate('getSelection().toString()')).toBe('');
	await page.getByRole('main', { name: 'Config' }).getByText('Open File').dblclick();
	expect(await page.evaluate('getSelection().toString()')).toBe('');
	await sideBar(page, 'Primary Side Bar').part.click({ clickCount: 3 });
	expect(await page.evaluate('getSelection().toString()')).toBe('');
});

test('each layout button shows and hides its part', async ({ page }) => {
	for (const { name, role, shown } of parts) {
		const button = page.getByRole('button', { name, exact: true });
		const part = page.getByRole(role, { name, exact: true, includeHidden: true });
		for (const visible of [!shown, shown]) {
			await button.click();
			await expect(button).toHaveAttribute('aria-pressed', String(visible));
			await expectShown(part, visible);
		}
	}
});

test('keyboard shortcuts show and hide each part', async ({ page }) => {
	for (const { name, role, shown, keys } of parts) {
		const button = page.getByRole('button', { name, exact: true });
		await expect(button).toHaveAttribute('aria-keyshortcuts', keys);
		for (const visible of [!shown, shown]) {
			await page.keyboard.press(keys);
			await expect(button).toHaveAttribute('aria-pressed', String(visible));
			await expectShown(page.getByRole(role, { name, exact: true, includeHidden: true }), visible);
		}
	}
});

test('a shortcut follows the letter a key types, wherever the key sits', async ({ page }) => {
	await page.locator('body').dispatchEvent('keydown', { key: 'b', code: 'KeyN', ctrlKey: true });
	await expect(page.getByRole('button', { name: 'Primary Side Bar' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
});

test('a key that types no Latin letter runs the shortcut for its place', async ({ page }) => {
	await page.locator('body').dispatchEvent('keydown', { key: 'и', code: 'KeyB', ctrlKey: true });
	await expect(page.getByRole('button', { name: 'Primary Side Bar' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
});

test.describe('on macOS', () => {
	test.use({
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
	});

	test('shortcuts use Cmd in place of Ctrl', async ({ page }) => {
		for (const { name, shown, keys } of parts) {
			const button = page.getByRole('button', { name, exact: true });
			const macKeys = keys.replace('Control', 'Meta');
			await expect(button).toHaveAttribute('aria-keyshortcuts', macKeys);
			await page.keyboard.press(keys);
			await expect(button).toHaveAttribute('aria-pressed', String(shown));
			await page.keyboard.press(macKeys);
			await expect(button).toHaveAttribute('aria-pressed', String(!shown));
		}
	});

	test('tooltips write keys as macOS does', async ({ page }) => {
		await page.getByRole('button', { name: 'Secondary Side Bar' }).hover();
		await expect(page.getByText('Toggle Secondary Side Bar (⌥⌘B)')).toBeVisible();
	});

	test('Option keeps the shortcut a key runs', async ({ page }) => {
		await page
			.locator('body')
			.dispatchEvent('keydown', { key: '∫', code: 'KeyB', metaKey: true, altKey: true });
		await expect(page.getByRole('button', { name: 'Secondary Side Bar' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
	});
});

test.describe('tooltips', () => {
	const tooltip = (page: Page, name: string, keys: string) =>
		page.getByText(`Toggle ${name} (${keys.replace('Control', 'Ctrl')})`);

	test('show the name and keys of each layout button after a moment', async ({ page }) => {
		for (const { name, keys } of parts) {
			await page.getByRole('button', { name, exact: true }).hover();
			await page.waitForTimeout(300);
			await expect(tooltip(page, name, keys)).toBeHidden();
			await expect(tooltip(page, name, keys)).toBeVisible();
			await page.mouse.move(640, 400);
			await expect(tooltip(page, name, keys)).toBeHidden();
		}
	});

	test('show at once while moving from one button to the next', async ({ page }) => {
		const [primary, panel] = parts;
		await page.getByRole('button', { name: primary.name }).hover();
		await expect(tooltip(page, primary.name, primary.keys)).toBeVisible();
		await page.getByRole('button', { name: panel.name }).hover();
		await expect(tooltip(page, panel.name, panel.keys)).toBeVisible({ timeout: 250 });
		await expect(tooltip(page, primary.name, primary.keys)).toBeHidden();
	});

	test('stay hidden after a click until the pointer leaves the button', async ({ page }) => {
		const [, , secondary] = parts;
		const button = page.getByRole('button', { name: secondary.name });
		const tip = tooltip(page, secondary.name, secondary.keys);
		await button.hover();
		await expect(tip).toBeVisible();
		await button.click();
		await expect(tip).toBeHidden();
		await button.hover({ position: { x: 1, y: 1 } });
		await page.waitForTimeout(700);
		await expect(tip).toBeHidden();

		await page.mouse.move(640, 400);
		await button.hover();
		await expect(tip).toBeVisible();

		await page.mouse.move(640, 400);
		await expect(tip).toBeHidden();
		await button.hover();
		await page.waitForTimeout(150);
		await button.click();
		await page.waitForTimeout(700);
		await expect(tip).toBeHidden();
	});

	test('stay hidden after Enter until focus leaves the button', async ({ page }) => {
		const [primary, panel] = parts;
		await page.getByRole('button', { name: 'Search' }).focus();
		await page.keyboard.press('Tab');
		await expect(tooltip(page, primary.name, primary.keys)).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(tooltip(page, primary.name, primary.keys)).toBeHidden();
		await page.waitForTimeout(700);
		await expect(tooltip(page, primary.name, primary.keys)).toBeHidden();

		await page.keyboard.press('Tab');
		await expect(tooltip(page, panel.name, panel.keys)).toBeVisible();
		await page.keyboard.press('Shift+Tab');
		await expect(tooltip(page, primary.name, primary.keys)).toBeVisible();
	});

	test('stay hidden when a menu or the Command Palette hands focus back', async ({ page }) => {
		const [primary] = parts;
		const button = page.getByRole('button', { name: primary.name, exact: true });
		const tip = tooltip(page, primary.name, primary.keys);
		await button.click();
		await page.mouse.move(640, 400);

		await page.getByRole('menuitem', { name: 'View' }).click();
		await page.getByRole('menu').getByText(primary.name).click();
		await expect(button).toBeFocused();
		await page.waitForTimeout(700);
		await expect(tip).toBeHidden();

		await page.keyboard.press('Control+Shift+P');
		await page.keyboard.type(primary.name);
		await page.keyboard.press('Enter');
		await expect(button).toBeFocused();
		await page.mouse.move(600, 400);
		await page.waitForTimeout(700);
		await expect(tip).toBeHidden();

		await button.hover();
		await expect(tip).toBeVisible();
	});

	test('stay hidden when focus comes back to the button under a resting pointer', async ({
		page
	}) => {
		const [, panel] = parts;
		const button = page.getByRole('button', { name: panel.name, exact: true });
		const tip = tooltip(page, panel.name, panel.keys);
		await button.click();
		for (const keys of [
			['F1', 'Escape'],
			['Alt+V', 'Escape', 'Escape']
		]) {
			for (const key of keys) await page.keyboard.press(key);
			await expect(button).toBeFocused();
			await page.waitForTimeout(700);
			await expect(tip).toBeHidden();
		}

		await page.mouse.move(640, 400);
		await button.hover();
		await expect(tip).toBeVisible();
	});

	test('stay hidden when focus comes back after a Tab released in another window', async ({
		page,
		context
	}) => {
		const [primary, panel] = parts;
		const button = page.getByRole('button', { name: primary.name, exact: true });
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
		await page.getByRole('button', { name: panel.name, exact: true }).focus();
		await page.keyboard.down('Tab');
		const other = await context.newPage();
		await expect.poll(() => page.evaluate('document.hasFocus()')).toBe(false);
		await other.keyboard.up('Tab');
		await page.bringToFront();
		await other.close();

		await button.click();
		await page.mouse.move(640, 400);
		await page.getByRole('menuitem', { name: 'View' }).click();
		await page.getByRole('menu').getByText(primary.name).click();
		await expect(button).toBeFocused();
		await page.waitForTimeout(700);
		await expect(tooltip(page, primary.name, primary.keys)).toBeHidden();
	});

	test('show on keyboard focus, and Esc hides them', async ({ page }) => {
		const [primary] = parts;
		await page.getByRole('button', { name: 'Search' }).focus();
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: primary.name })).toBeFocused();
		await expect(tooltip(page, primary.name, primary.keys)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(tooltip(page, primary.name, primary.keys)).toBeHidden();
	});
});

test('holding a shortcut toggles its part once', async ({ page }) => {
	await page.keyboard.down('Control');
	await page.keyboard.down('b');
	await page.keyboard.down('b');
	await page.keyboard.up('b');
	await page.keyboard.up('Control');
	await expect(page.getByRole('button', { name: 'Primary Side Bar' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
});

test('a keydown event that is not a key press is ignored', async ({ page }) => {
	const errors: Error[] = [];
	page.on('pageerror', (error) => errors.push(error));
	await page.evaluate("document.body.dispatchEvent(new Event('keydown', { bubbles: true }))");
	await expect(page.getByRole('button', { name: 'Primary Side Bar' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	expect(errors).toEqual([]);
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

// The drawing the title bar icon shows: its width in image pixels, or 'vector'.
const drawnWidth =
	"(async () => { const src = document.querySelector('header img').currentSrc; if (src.startsWith('data:image/svg+xml,')) return 'vector'; const image = new Image(); image.src = src; await image.decode(); return image.naturalWidth; })()";

test('the title bar shows the icon drawn for the display scale', async ({ browser }) => {
	for (const { scale, drawn } of [
		{ scale: 1, drawn: 16 },
		{ scale: 1.25, drawn: 20 },
		{ scale: 1.5, drawn: 24 },
		{ scale: 1.75, drawn: 32 },
		{ scale: 2, drawn: 32 },
		{ scale: 2.25, drawn: 'vector' },
		{ scale: 4, drawn: 'vector' }
	]) {
		const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale });
		await page.goto(app);

		const icon = page.getByRole('banner').locator('img');
		await expect(icon).toHaveJSProperty('complete', true);
		expect(await icon.boundingBox()).toEqual({ x: 12, y: 10, width: 16, height: 16 });
		expect(await page.evaluate(drawnWidth), `at ${String(scale)}x`).toBe(drawn);
		await page.close();
	}
});

test('the title bar icon follows a change of display scale', async ({ browser }) => {
	for (const { scale, drawn } of [
		{ scale: 1.25, drawn: 20 },
		{ scale: 1.5, drawn: 24 },
		{ scale: 2, drawn: 32 },
		{ scale: 3, drawn: 'vector' }
	]) {
		// Without Playwright's own emulation, the page sees the change as it would a move to another
		// screen. Chromium reports only the first such change to a page, so each gets its own.
		const context = await browser.newContext({ viewport: null });
		const page = await context.newPage();
		await page.goto(app);
		await expect(page.locator('header img')).toHaveAttribute('src', /^data:/);

		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setDeviceMetricsOverride', {
			width: 0,
			height: 0,
			deviceScaleFactor: scale,
			mobile: false
		});
		await expect
			.poll(() => page.evaluate(drawnWidth), { message: `at ${String(scale)}x` })
			.toBe(drawn);
		await context.close();
	}
});

test('the title bar icon cannot be dragged, and a right-click on it opens no menu', async ({
	page
}) => {
	await page.evaluate("window.drags = 0; addEventListener('dragstart', () => window.drags++)");
	const icon = await page.getByRole('banner').locator('img').boundingBox();
	if (!icon) throw new Error('No icon');
	await page.mouse.move(icon.x + 10, icon.y + 10);
	await page.mouse.down();
	await page.mouse.move(300, 300, { steps: 10 });
	await page.mouse.up();
	expect(await page.evaluate('window.drags')).toBe(0);

	await page.evaluate(
		"window.menus = 0; addEventListener('contextmenu', (event) => { if (!event.defaultPrevented) window.menus++; })"
	);
	await page.mouse.click(icon.x + 8, icon.y + 8, { button: 'right' });
	await page.mouse.click(640, 400, { button: 'right' });
	expect(await page.evaluate('window.menus')).toBe(1);
});

const width = async (locator: Locator) => (await locator.boundingBox())?.width;

// The workbench has seen a new window size by the frame after next.
const afterResize = (page: Page) =>
	page.evaluate(
		'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
	);

// Hidden parts stay in the page, so checking that one is hidden also checks that it is there.
async function expectShown(part: Locator, shown: boolean) {
	await expect(part).toBeAttached();
	await expect(part).toBeVisible({ visible: shown });
}

function sideBar(page: Page, name: 'Primary Side Bar' | 'Secondary Side Bar') {
	return {
		part: page.getByRole('complementary', { name, exact: true, includeHidden: true }),
		button: page.getByRole('button', { name, exact: true })
	};
}

test.describe('parts that run out of room', () => {
	test('shrink the least recently used side bar first, and keep the size', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await page.setViewportSize({ width: 1000, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(200);
		await expect.poll(() => width(secondary.part)).toBe(259);

		await page.setViewportSize(size);
		await afterResize(page);
		await expect.poll(() => width(primary.part)).toBe(200);
		await expect.poll(() => width(secondary.part)).toBe(259);
	});

	test('close the least recently used side bar once both are at their minimum', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await page.setViewportSize({ width: 1000, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(200);
		await page.setViewportSize({ width: 900, height: size.height });
		await expectShown(primary.part, false);
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');
		await expect.poll(() => width(secondary.part)).toBe(259);

		await page.setViewportSize(size);
		await afterResize(page);
		await expectShown(primary.part, false);
	});

	test('keep the side bar used last', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await primary.part.click();
		await page.setViewportSize({ width: 900, height: size.height });
		await expectShown(secondary.part, false);
		await expect(primary.part).toBeVisible();
	});

	test('make room for a side bar when it opens', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await page.setViewportSize({ width: 1000, height: size.height });
		await secondary.button.click();
		await expect.poll(() => width(primary.part)).toBe(200);
		await expect.poll(() => width(secondary.part)).toBe(259);

		await page.setViewportSize({ width: 900, height: size.height });
		await expectShown(primary.part, false);
		await primary.button.click();
		await expect(primary.part).toBeVisible();
		await expectShown(secondary.part, false);
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'false');
	});

	test('close in a window smaller than the config, which grows back after', async ({ page }) => {
		await sideBar(page, 'Secondary Side Bar').button.click();
		await page.getByRole('button', { name: 'Panel', exact: true }).click();
		await page.setViewportSize({ width: 400, height: 300 });
		await expect(page.getByRole('main')).toHaveAccessibleName('Config');
		await expectShown(sideBar(page, 'Primary Side Bar').part, false);
		await expectShown(sideBar(page, 'Secondary Side Bar').part, false);

		await page.setViewportSize(size);
		await afterResize(page);
		await expect.poll(() => width(page.getByRole('main'))).toBe(1226);
	});

	test('shrink the panel, and close it when even its minimum does not fit', async ({ page }) => {
		const button = page.getByRole('button', { name: 'Panel', exact: true });
		const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
		await button.click();
		await page.setViewportSize({ width: size.width, height: 400 });
		await expect.poll(async () => (await panel.boundingBox())?.height).toBe(128);

		await page.setViewportSize({ width: size.width, height: 360 });
		await expectShown(panel, false);
		await expect(button).toHaveAttribute('aria-pressed', 'false');
	});
});

test.describe('parts that do not fit even alone', () => {
	const tiny = { width: 640, height: 800 };

	test('close, and cover the config while opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const main = page.getByRole('main');
		await page.setViewportSize(tiny);
		await expectShown(primary.part, false);
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');
		await expect(main).toHaveAccessibleName('Config');

		await primary.button.click();
		await expect(main).toHaveAccessibleName('Primary Side Bar');
		await expect(main).toBeFocused();

		await primary.button.click();
		await expect(main).toHaveAccessibleName('Config');
		await expectShown(primary.part, false);
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');
	});

	test('switch when the other side bar is opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await expectShown(primary.part, false);
		await primary.button.click();
		await sideBar(page, 'Secondary Side Bar').button.click();

		await expect(page.getByRole('main')).toHaveAccessibleName('Secondary Side Bar');
		await expectShown(primary.part, false);
	});

	test('give way to the config when the panel is opened', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await expectShown(primary.part, false);
		await primary.button.click();
		await page.getByRole('button', { name: 'Panel', exact: true }).click();

		await expect(page.getByRole('main')).toHaveAccessibleName('Config');
		await expect(
			page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true })
		).toBeVisible();
		await expectShown(primary.part, false);
	});

	test('move beside the config when there is room', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await page.setViewportSize(tiny);
		await expectShown(primary.part, false);
		await primary.button.click();

		await page.setViewportSize(size);
		await expect(page.getByRole('main')).toHaveAccessibleName('Config');
		await expect(primary.part).toBeVisible();
	});

	test('keep covering while a side bar opens beside them', async ({ page }) => {
		const panel = page.getByRole('button', { name: 'Panel', exact: true });
		const secondary = sideBar(page, 'Secondary Side Bar');
		const main = page.getByRole('main');
		await page.setViewportSize({ width: 1280, height: 360 });
		await afterResize(page);
		await panel.click();
		await secondary.button.click();
		await expect(main).toHaveAccessibleName('Panel');
		await expect(secondary.part).toBeVisible();
		await expect(panel).toHaveAttribute('aria-pressed', 'true');

		// The primary side bar has room in this window; the secondary, with its wider frame, has not.
		const primary = sideBar(page, 'Primary Side Bar');
		await panel.click();
		await secondary.button.click();
		await primary.button.click();
		await page.setViewportSize({ width: 737, height: size.height });
		await afterResize(page);
		await secondary.button.click();
		await expect(main).toHaveAccessibleName('Secondary Side Bar');
		await primary.button.click();
		await expect(main).toHaveAccessibleName('Secondary Side Bar');
		await expect(primary.part).toBeVisible();
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'true');
	});

	test('keep covering until the docked side bar fits beside them', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		const main = page.getByRole('main');
		await page.setViewportSize({ width: 737, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(202);
		await secondary.button.click();
		await expect(main).toHaveAccessibleName('Secondary Side Bar');
		const covered = (await width(main)) ?? 0;

		// The secondary side bar now has room alone, but not beside the primary.
		await page.setViewportSize({ width: 740, height: size.height });
		await afterResize(page);
		await expect.poll(() => width(main)).toBe(covered + 3);
		await expect(main).toHaveAccessibleName('Secondary Side Bar');
		await expect(primary.part).toBeVisible();
		await expect(primary.button).toHaveAttribute('aria-pressed', 'true');

		await page.setViewportSize({ width: 941, height: size.height });
		await expect(main).toHaveAccessibleName('Config');
		await expect.poll(() => width(primary.part)).toBe(200);
		await expect.poll(() => width(secondary.part)).toBe(200);
	});

	test('move beside the config once the docked side bar closes', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		const main = page.getByRole('main');
		await page.setViewportSize({ width: 737, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(202);
		await secondary.button.click();
		await page.setViewportSize({ width: 740, height: size.height });
		await afterResize(page);
		await expect(main).toHaveAccessibleName('Secondary Side Bar');

		await primary.button.click();
		await expect(main).toHaveAccessibleName('Config');
		await expect.poll(() => width(secondary.part)).toBe(200);
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'true');
	});

	test('cover with the panel in a short window', async ({ page }) => {
		const button = page.getByRole('button', { name: 'Panel', exact: true });
		const main = page.getByRole('main');
		await page.setViewportSize({ width: 1280, height: 360 });
		await afterResize(page);
		await button.click();
		await expect(main).toHaveAccessibleName('Panel');

		await button.click();
		await expect(main).toHaveAccessibleName('Config');
		await expectShown(
			page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true }),
			false
		);
	});
});

test.describe('resizing', () => {
	// The middle of the 4px strip on one side of a card, where its sash is.
	async function sash(card: Locator, side: 'left' | 'right' | 'top' | 'bottom') {
		const box = await card.boundingBox();
		if (!box) throw new Error('The card is hidden');
		const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		if (side === 'left') return { ...middle, x: box.x - 2 };
		if (side === 'right') return { ...middle, x: box.x + box.width + 2 };
		if (side === 'top') return { ...middle, y: box.y - 2 };
		return { ...middle, y: box.y + box.height + 2 };
	}

	async function drag(
		page: Page,
		from: { x: number; y: number },
		moves: readonly { x?: number; y?: number }[]
	) {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		for (const move of moves) await page.mouse.move(from.x + (move.x ?? 0), from.y + (move.y ?? 0));
		await page.mouse.up();
	}

	test('side bars grow until the config reaches its minimum width', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: 100 }]);
		expect(await width(primary.part)).toBe(380);

		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: 2000 }]);
		expect(await width(page.getByRole('main'))).toBe(480);
	});

	test('pushing against the config shrinks the other side bar, then collapses it', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: 250 }]);
		expect(await width(secondary.part)).toBe(209);
		expect(await width(page.getByRole('main'))).toBe(480);

		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: 300 }, { x: 0 }]);
		expect(await width(secondary.part)).toBe(209);
		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: 300 }]);
		await expectShown(secondary.part, false);
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'false');
	});

	test('a part dragged past half its minimum collapses, and dragging back reopens it', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: -60 }, { x: -190 }]);
		await expectShown(primary.part, false);
		await expect(primary.button).toHaveAttribute('aria-pressed', 'false');

		await primary.button.click();
		expect(await width(primary.part)).toBe(280);
		await drag(page, await sash(primary.part.locator('..'), 'right'), [{ x: -190 }, { x: -60 }]);
		expect(await width(primary.part)).toBe(220);
	});

	test.describe('with touch', () => {
		test.use({ hasTouch: true });

		test('a drag follows the pointer that started it', async ({ page }) => {
			const primary = sideBar(page, 'Primary Side Bar');
			const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
			await page.getByRole('button', { name: 'Panel', exact: true }).click();
			const cdp = await page.context().newCDPSession(page);
			const touch = (type: 'touchStart' | 'touchMove', x: number, y: number) =>
				cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y }] });

			const from = await sash(primary.part.locator('..'), 'right');
			const other = await sash(panel, 'top');
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(from.x + 40, from.y);
			await touch('touchStart', other.x, other.y);
			await touch('touchMove', other.x, other.y - 60);
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await page.mouse.move(from.x + 60, from.y);
			await page.mouse.up();
			expect(await width(primary.part)).toBe(340);
			expect((await panel.boundingBox())?.height).toBe(200);
		});

		test('a press on another sash during a drag selects no text', async ({ page }) => {
			// Labels can't be selected; this stands in for text that can, such as the config's.
			await page.evaluate("document.documentElement.style.userSelect = 'text'");
			const primary = sideBar(page, 'Primary Side Bar');
			const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
			await page.getByRole('button', { name: 'Panel', exact: true }).click();
			const cdp = await page.context().newCDPSession(page);
			const from = await sash(primary.part.locator('..'), 'right');
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x: from.x + 20, y: from.y }]
			});

			const other = await sash(panel, 'top');
			await page.mouse.move(other.x, other.y);
			await page.mouse.down();
			await page.mouse.move(other.x - 600, other.y - 300);
			await page.mouse.move(other.x + 200, other.y + 300);
			await page.mouse.up();
			expect(await page.evaluate('getSelection().toString()')).toBe('');
		});
	});

	test('a part that no longer fits after a drag shrinks when the drag ends', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
		const height = async () => (await panel.boundingBox())?.height;
		await page.getByRole('button', { name: 'Panel', exact: true }).click();
		const from = await sash(primary.part.locator('..'), 'right');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 20, from.y);
		await page.setViewportSize({ width: size.width, height: 420 });
		await expect.poll(height).toBe(148);

		await page.mouse.move(from.x + 40, from.y);
		await page.mouse.up();
		await expect.poll(height).toBe(148);
		expect(await width(primary.part)).toBe(320);
	});

	test('shortcuts do nothing during a drag', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const panel = page.getByRole('button', { name: 'Panel' });
		const from = await sash(primary.part.locator('..'), 'right');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 40, from.y);
		await page.keyboard.press('Control+J');
		await expect(panel).toHaveAttribute('aria-pressed', 'false');
		await page.mouse.move(from.x + 50, from.y);
		await page.mouse.up();
		await expect(panel).toHaveAttribute('aria-pressed', 'false');
		expect(await width(primary.part)).toBe(330);
	});

	test('commands from the Command Palette do nothing during a drag', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const panel = page.getByRole('button', { name: 'Panel' });
		await page.keyboard.press('F1');
		await page.keyboard.type('panel');
		const from = await sash(primary.part.locator('..'), 'right');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 40, from.y);
		await page.keyboard.press('Enter');
		await expect(panel).toHaveAttribute('aria-pressed', 'false');
		await page.mouse.move(from.x + 50, from.y);
		await page.mouse.up();
		await expect(panel).toHaveAttribute('aria-pressed', 'false');
		expect(await width(primary.part)).toBe(330);
	});

	test('double-clicking a sash switches between the default size and yours', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await drag(page, await sash(card, 'right'), [{ x: 100 }]);

		const { x, y } = await sash(card, 'right');
		await page.mouse.dblclick(x, y);
		expect(await width(primary.part)).toBe(280);
		await page.mouse.dblclick(x - 100, y);
		expect(await width(primary.part)).toBe(380);
	});

	async function doubleClickSash(card: Locator, side: 'right' | 'top' = 'right') {
		const { x, y } = await sash(card, side);
		await card.page().mouse.dblclick(x, y);
	}

	test('double-clicking a sash keeps your size when the default size does not fit', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await page.setViewportSize({ width: 800, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(265);
		await drag(page, await sash(card, 'right'), [{ x: -25 }]);
		expect(await width(primary.part)).toBe(240);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(240);
	});

	test('double-clicking the panel sash keeps your height when the default does not fit', async ({
		page
	}) => {
		const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
		const height = async () => (await panel.boundingBox())?.height;
		await page.getByRole('button', { name: 'Panel', exact: true }).click();
		await page.setViewportSize({ width: size.width, height: 422 });
		await expect.poll(height).toBe(150);
		await drag(page, await sash(panel, 'top'), [{ y: 30 }]);
		expect(await height()).toBe(120);

		await doubleClickSash(panel, 'top');
		expect(await height()).toBe(150);
		await doubleClickSash(panel, 'top');
		expect(await height()).toBe(120);
	});

	test('double-clicking a sash leaves the docked side bar on the other side its minimum', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		const card = primary.part.locator('..');
		await secondary.button.click();
		await page.setViewportSize({ width: 1000, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(200);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(259);
		expect(await width(secondary.part)).toBe(200);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(200);
		expect(await width(secondary.part)).toBe(200);
	});

	test('double-clicking back to your size leaves the other side bar its minimum', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		const card = primary.part.locator('..');
		await drag(page, await sash(card, 'right'), [{ x: 420 }]);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await secondary.button.click();

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(539);
		expect(await width(secondary.part)).toBe(200);
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'true');
	});

	test('double-clicking brings back your full size once it fits again', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		const card = primary.part.locator('..');
		await drag(page, await sash(card, 'right'), [{ x: 420 }]);
		await doubleClickSash(card);
		await secondary.button.click();
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(539);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(539);
		await secondary.button.click();
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(700);
	});

	test('double-clicking at a default that did not fit toggles once it fits', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await page.setViewportSize({ width: 740, height: 500 });
		await expect.poll(() => width(primary.part)).toBe(205);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(205);

		await page.setViewportSize(size);
		await afterResize(page);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(205);
	});

	test('a size dragged to the largest that fits becomes your size', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await page.setViewportSize({ width: 800, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(265);
		await drag(page, await sash(card, 'right'), [{ x: -25 }]);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
		await drag(page, await sash(card, 'right'), [{ x: -15 }, { x: 0 }]);
		expect(await width(primary.part)).toBe(265);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
		await page.setViewportSize(size);
		await afterResize(page);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
	});

	test('a part dragged open at the largest size that fits takes it as your size', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await page.setViewportSize({ width: 800, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(265);
		await drag(page, await sash(card, 'right'), [{ x: -25 }]);
		await doubleClickSash(card);
		await page.getByRole('button', { name: 'Primary Side Bar', exact: true }).click();
		await expect(primary.part).toBeHidden();
		await drag(page, await sash(page.getByRole('main'), 'left'), [{ x: 400 }]);
		expect(await width(primary.part)).toBe(265);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
		await page.setViewportSize(size);
		await afterResize(page);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(265);
	});

	test('a drag to a largest size near the default keeps your size', async ({ page }) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const card = primary.part.locator('..');
		await page.setViewportSize({ width: 813, height: size.height });
		await expect.poll(() => width(primary.part)).toBe(278);
		await drag(page, await sash(card, 'right'), [{ x: -38 }]);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(278);
		await drag(page, await sash(card, 'right'), [{ x: -10 }]);
		await drag(page, await sash(card, 'right'), [{ x: 10 }]);

		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(240);
		await page.setViewportSize(size);
		await afterResize(page);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(280);
		await doubleClickSash(card);
		expect(await width(primary.part)).toBe(240);
	});

	test('the panel grows upward', async ({ page }) => {
		const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
		await page.getByRole('button', { name: 'Panel', exact: true }).click();
		await drag(page, await sash(panel, 'top'), [{ y: -100 }]);
		expect((await panel.boundingBox())?.height).toBe(300);
	});

	test('dragging the left edge of the config opens the hidden primary side bar', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const config = page.getByRole('main');
		await primary.button.click();
		await drag(page, await sash(config, 'left'), [{ x: 40 }]);
		await expectShown(primary.part, false);

		await drag(page, await sash(config, 'left'), [{ x: 120 }, { x: 301 }]);
		expect(await width(primary.part)).toBe(300);
		await expect(primary.button).toHaveAttribute('aria-pressed', 'true');
	});

	test('a side bar dragged open closes the other when both cannot keep their minimum', async ({
		page
	}) => {
		const primary = sideBar(page, 'Primary Side Bar');
		const secondary = sideBar(page, 'Secondary Side Bar');
		await secondary.button.click();
		await page.setViewportSize({ width: 900, height: size.height });
		await expectShown(primary.part, false);
		expect(await width(secondary.part)).toBe(280);

		await drag(page, await sash(page.getByRole('main'), 'left'), [{ x: 120 }, { x: 101 }]);
		expect(await width(primary.part)).toBe(200);
		await expectShown(secondary.part, false);
		await expect(secondary.button).toHaveAttribute('aria-pressed', 'false');
	});

	test('dragging the bottom edge of the config opens the hidden panel', async ({ page }) => {
		const panel = page.getByRole('region', { name: 'Panel', exact: true, includeHidden: true });
		await drag(page, await sash(page.getByRole('main'), 'bottom'), [{ y: -40 }]);
		await expectShown(panel, false);

		await drag(page, await sash(page.getByRole('main'), 'bottom'), [{ y: -80 }, { y: -204 }]);
		expect((await panel.boundingBox())?.height).toBe(200);
	});

	test('the hidden secondary side bar does not open from the edge of the window', async ({
		page
	}) => {
		const secondary = sideBar(page, 'Secondary Side Bar');
		await drag(page, await sash(page.getByRole('main'), 'right'), [{ x: -300 }]);
		await expectShown(secondary.part, false);
	});
});
