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
	await title.click();
	const box = await menu.boundingBox();
	if (!box) throw new Error('No menu');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	// Narrow windows push the menu left until it opens from the title's right edge instead.
	const fits = Math.ceil(box.x + box.width);
	const seen = new Set<boolean>();
	for (let width = fits - 15; width <= fits + 15; width++) {
		await page.setViewportSize({ width, height: 600 });
		await title.click();
		const under = (await menu.boundingBox())?.x === (await title.boundingBox())?.x;
		seen.add(under);
		await expect(menu).toHaveCSS('border-top-left-radius', under ? '0px' : /^[1-9]/);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
	}
	expect(seen.size).toBe(2);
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

// The computed corner radius, in px, of the first or last element a selector matches.
async function radius(page: Page, selector: string, corner = 'TopRight', last = false) {
	const element = `[...document.querySelectorAll(${JSON.stringify(selector)})].at(${last ? '-1' : '0'})`;
	return parseFloat(
		String(await page.evaluate(`getComputedStyle(${element}).border${corner}Radius`))
	);
}

// The inner element sits as far in from the outer one on both sides of their left corner, and its
// radius there is that much smaller.
async function expectParallel(
	page: Page,
	outer: string,
	inner: string,
	side: 'Top' | 'Bottom',
	last = false
) {
	const a = await page.locator(outer).boundingBox();
	const b = await page
		.locator(inner)
		.nth(last ? -1 : 0)
		.boundingBox();
	if (!a || !b) throw new Error('An element is hidden');
	const inset = b.x - a.x;
	expect(inset).toBeGreaterThan(0);
	expect(side === 'Top' ? b.y - a.y : a.y + a.height - (b.y + b.height)).toBeCloseTo(inset);
	const corner = `${side}Left`;
	expect(await radius(page, outer, corner)).toBeCloseTo(
		(await radius(page, inner, corner, last)) + inset
	);
}

test('menus and the Command Palette round their corners parallel to the rows inside', async ({
	page
}) => {
	await page.getByRole('menuitem', { name: 'View' }).click();
	const menu = '[role=menu]:popover-open';
	await expectParallel(page, menu, `${menu} [aria-keyshortcuts]`, 'Bottom', true);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');

	await page.keyboard.press('Control+Shift+P');
	await expectParallel(page, 'dialog', '[role=combobox]', 'Top');
	await expectParallel(page, 'dialog', '[role=option]', 'Bottom', true);
});

test('controls share one corner radius, and cards, menus and the Command Palette another', async ({
	page
}) => {
	const control = await radius(page, '[popovertarget=command-palette]');
	const card = await radius(page, 'main');
	expect(card).toBeGreaterThan(control);
	const expectRadius = async (selector: string, expected: number) => {
		expect(await radius(page, selector)).toBe(expected);
	};

	await expectRadius('[role=menubar] [role=menuitem]', control);
	await expectRadius('button[aria-label=Panel]', control);
	await page.getByRole('menuitem', { name: 'View' }).click();
	await expectRadius('[role=menu]', card);
	await expectRadius('[role=menu] [aria-keyshortcuts]', control);
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');

	await page.keyboard.press('Control+Shift+P');
	await expectRadius('dialog', card);
	await expectRadius('[role=combobox]', control);
	await expectRadius('[role=option]', control);
	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: 'Panel', exact: true }).hover();
	await expect(page.getByText('Toggle Panel (Ctrl+J)')).toBeVisible();
	await expectRadius('#panel-tooltip', control);
});

test('the Command Palette covers the search box under it, corners included', async ({ page }) => {
	const search = page.getByRole('button', { name: 'Search' });
	const palette = page.getByRole('dialog', { name: 'Command Palette' });
	for (const width of [1280, 1920]) {
		await page.setViewportSize({ width, height: 800 });
		await page.keyboard.press('Control+Shift+P');
		const [box, cover] = [await search.boundingBox(), await palette.boundingBox()];
		if (!box || !cover) throw new Error('An element is hidden');
		// The palette's corners are rounder, so the box sits in by the difference.
		const inset =
			(await radius(page, 'dialog')) - (await radius(page, '[popovertarget=command-palette]'));
		expect(box.x - cover.x).toBeGreaterThanOrEqual(inset);
		expect(cover.x + cover.width - (box.x + box.width)).toBeGreaterThanOrEqual(inset);
		await page.keyboard.press('Escape');
	}
});
