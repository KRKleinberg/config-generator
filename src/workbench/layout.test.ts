import { describe, expect, it } from 'vitest';
import { dockSideBars, panelFits } from './layout.ts';

// Margins 8, activity bar card 42, gap 4, config 480, primary side bar 281, secondary card 286.
const bothFit = 1101;

describe('dockSideBars', () => {
	it('docks both side bars when they fit beside the config at its minimum width', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], bothFit)).toEqual(
			new Set(['primarySideBar', 'secondarySideBar'])
		);
	});

	it('folds the least recently used side bar first', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], bothFit - 1)).toEqual(
			new Set(['secondarySideBar'])
		);
		expect(dockSideBars(['secondarySideBar', 'primarySideBar'], bothFit - 1)).toEqual(
			new Set(['primarySideBar'])
		);
	});

	it('folds a side bar that does not fit even alone', () => {
		expect(dockSideBars(['primarySideBar'], 814)).toEqual(new Set());
		expect(dockSideBars(['primarySideBar'], 815)).toEqual(new Set(['primarySideBar']));
	});

	it('docks an older side bar that fits when the newest does not', () => {
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], 815)).toEqual(
			new Set(['primarySideBar'])
		);
	});

	it('docks nothing when no side bar is open', () => {
		expect(dockSideBars([], 1920)).toEqual(new Set());
	});
});

describe('panelFits', () => {
	it('fits the panel while the config keeps its minimum height', () => {
		expect(panelFits(404)).toBe(true);
		expect(panelFits(403)).toBe(false);
	});
});
