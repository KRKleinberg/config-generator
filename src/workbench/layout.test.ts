import { describe, expect, it } from 'vitest';
import {
	defaultSizes,
	fitPanel,
	fitSideBars,
	maxPanelHeight,
	maxSideBarWidth,
	resize,
	resizeSideBar,
	toggleDefaultSize
} from './layout.ts';

// Margins 8, activity bar card 42, gap 4, config 480, primary side bar 281, secondary card 286.
const bothFit = 1101;
const both = new Set(['primarySideBar', 'secondarySideBar'] as const);

describe('fitSideBars', () => {
	const open = ['primarySideBar', 'secondarySideBar'] as const;

	it('keeps side bars as they are when they fit', () => {
		expect(fitSideBars(open, bothFit, defaultSizes)).toEqual({
			open: ['primarySideBar', 'secondarySideBar'],
			widths: { primarySideBar: 280, secondarySideBar: 280 }
		});
	});

	it('shrinks the least recently used side bar first, down to its minimum', () => {
		expect(fitSideBars(open, bothFit - 50, defaultSizes).widths).toEqual({
			primarySideBar: 230,
			secondarySideBar: 280
		});
		expect(fitSideBars(open, bothFit - 100, defaultSizes).widths).toEqual({
			primarySideBar: 200,
			secondarySideBar: 260
		});
		expect(fitSideBars(open.toReversed(), bothFit - 50, defaultSizes).widths).toEqual({
			primarySideBar: 280,
			secondarySideBar: 230
		});
	});

	it('closes the least recently used side bar once both are at their minimum', () => {
		expect(fitSideBars(open, 941, defaultSizes)).toEqual({
			open: ['primarySideBar', 'secondarySideBar'],
			widths: { primarySideBar: 200, secondarySideBar: 200 }
		});
		expect(fitSideBars(open, 940, defaultSizes)).toEqual({
			open: ['secondarySideBar'],
			widths: { primarySideBar: 280, secondarySideBar: 280 }
		});
	});

	it('closes a side bar that does not fit even alone, and keeps one that does', () => {
		expect(fitSideBars(open, 737, defaultSizes)).toEqual({
			open: ['primarySideBar'],
			widths: { primarySideBar: 202, secondarySideBar: 280 }
		});
		expect(fitSideBars(open, 734, defaultSizes).open).toEqual([]);
	});

	it('closes every side bar in a row narrower than the config', () => {
		expect(fitSideBars(open, 400, defaultSizes).open).toEqual([]);
	});
});

describe('fitPanel', () => {
	it('shrinks the panel while the config keeps its minimum height', () => {
		expect(fitPanel(404, 200)).toBe(200);
		expect(fitPanel(404, 300)).toBe(200);
		expect(fitPanel(304, 200)).toBe(100);
	});

	it('closes the panel when even its minimum height does not fit', () => {
		expect(fitPanel(303, 200)).toBeNull();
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

	it('collapses the other side bar when the dragged one has no room for its minimum', () => {
		const hidden = { ...defaultSizes, primarySideBar: 0 };
		const open = (delta: number) =>
			resizeSideBar('primarySideBar', delta, hidden, new Set(['secondarySideBar']), 900);
		expect(open(100)).toEqual({ primarySideBar: 200, secondarySideBar: null });
		expect(open(250)).toEqual({ primarySideBar: 250, secondarySideBar: null });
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
