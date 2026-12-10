import { describe, expect, it } from 'vitest';
import {
	defaultSizes,
	dockSideBars,
	maxPanelHeight,
	maxSideBarWidth,
	panelFits,
	resize,
	resizeSideBar,
	toggleDefaultSize
} from './layout.ts';

// Margins 8, activity bar card 42, gap 4, config 480, primary side bar 281, secondary card 286.
const bothFit = 1101;
const both = new Set(['primarySideBar', 'secondarySideBar'] as const);

describe('dockSideBars', () => {
	it('docks both side bars when they fit beside the config at its minimum width', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], bothFit, defaultSizes)).toEqual(
			new Set(['primarySideBar', 'secondarySideBar'])
		);
	});

	it('folds the least recently used side bar first', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], bothFit - 1, defaultSizes)).toEqual(
			new Set(['secondarySideBar'])
		);
		expect(dockSideBars(['secondarySideBar', 'primarySideBar'], bothFit - 1, defaultSizes)).toEqual(
			new Set(['primarySideBar'])
		);
	});

	it('folds a side bar that does not fit even alone', () => {
		expect(dockSideBars(['primarySideBar'], 814, defaultSizes)).toEqual(new Set());
		expect(dockSideBars(['primarySideBar'], 815, defaultSizes)).toEqual(
			new Set(['primarySideBar'])
		);
	});

	it('docks an older side bar that fits when the newest does not', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], 815, defaultSizes)).toEqual(
			new Set(['primarySideBar'])
		);
	});

	it('makes room for a side bar at the width the user set', () => {
		const widths = { ...defaultSizes, primarySideBar: 380 };
		expect(dockSideBars(['primarySideBar'], 915, widths)).toEqual(new Set(['primarySideBar']));
		expect(dockSideBars(['primarySideBar'], 914, widths)).toEqual(new Set());
	});

	it('docks nothing when no side bar is open', () => {
		expect(dockSideBars([], 1920, defaultSizes)).toEqual(new Set());
	});
});

describe('panelFits', () => {
	it('fits the panel while the config keeps its minimum height', () => {
		expect(panelFits(404, 200)).toBe(true);
		expect(panelFits(403, 200)).toBe(false);
		expect(panelFits(304, 100)).toBe(true);
	});
});

describe('resizeSideBar', () => {
	const primaryOnly = new Set(['primarySideBar'] as const);
	const drag = (delta: number, docked: ReadonlySet<'primarySideBar' | 'secondarySideBar'> = both) =>
		resizeSideBar('primarySideBar', delta, defaultSizes, docked, bothFit);

	it('stops where the config reaches its minimum width when it is alone', () => {
		expect(drag(400, primaryOnly)).toEqual({ primarySideBar: 566, secondarySideBar: 280 });
	});

	it('shrinks the other side bar once the config is at its minimum width', () => {
		expect(drag(50)).toEqual({ primarySideBar: 330, secondarySideBar: 230 });
	});

	it('holds the other side bar at its minimum, then collapses it past half of it', () => {
		expect(drag(100)).toEqual({ primarySideBar: 360, secondarySideBar: 200 });
		expect(drag(181)).toEqual({ primarySideBar: 461, secondarySideBar: null });
		expect(drag(400)).toEqual({ primarySideBar: 566, secondarySideBar: null });
	});

	it('leaves the other side bar alone when the dragged one collapses', () => {
		expect(drag(-181)).toEqual({ primarySideBar: null, secondarySideBar: 280 });
	});

	it('opens a side bar from zero once the drag passes half its minimum', () => {
		const hidden = { ...defaultSizes, primarySideBar: 0 };
		const open = (delta: number) =>
			resizeSideBar('primarySideBar', delta, hidden, new Set(['secondarySideBar']), bothFit);
		expect(open(99)).toEqual({ primarySideBar: null, secondarySideBar: 280 });
		expect(open(100)).toEqual({ primarySideBar: 200, secondarySideBar: 280 });
	});

	it('works the same from the secondary side bar', () => {
		expect(resizeSideBar('secondarySideBar', 50, defaultSizes, both, bothFit)).toEqual({
			primarySideBar: 230,
			secondarySideBar: 330
		});
	});
});

describe('maxSideBarWidth', () => {
	it('leaves the config its minimum width', () => {
		expect(maxSideBarWidth('primarySideBar', bothFit)).toBe(566);
		expect(maxSideBarWidth('secondarySideBar', bothFit)).toBe(561);
	});
});

describe('maxPanelHeight', () => {
	it('leaves the config its minimum height', () => {
		expect(maxPanelHeight(404)).toBe(200);
	});
});

describe('resize', () => {
	it('follows the drag between the minimum and the maximum', () => {
		expect(resize(280, 50, 200, 400)).toBe(330);
		expect(resize(280, 500, 200, 400)).toBe(400);
		expect(resize(280, -150, 200, 400)).toBe(200);
	});

	it('collapses the part once the drag goes past half the minimum', () => {
		expect(resize(280, -180, 200, 400)).toBe(200);
		expect(resize(280, -181, 200, 400)).toBeNull();
	});

	it('keeps sizes to whole pixels', () => {
		expect(resize(280, 10.6, 200, 400)).toBe(291);
	});
});

describe('toggleDefaultSize', () => {
	it('goes to the default size and saves the size the user set', () => {
		expect(toggleDefaultSize(400, 280, 280)).toEqual({ size: 280, saved: 400 });
	});

	it('goes back to the saved size from near the default', () => {
		expect(toggleDefaultSize(282, 280, 400)).toEqual({ size: 400, saved: 400 });
	});

	it('stays at the default until a size is saved', () => {
		expect(toggleDefaultSize(280, 280, 280)).toEqual({ size: 280, saved: 280 });
	});
});
