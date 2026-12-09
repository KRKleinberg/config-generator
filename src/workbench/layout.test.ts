import { describe, expect, it } from 'vitest';
import { dockSideBars } from './layout.ts';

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

	it('keeps the most recently used side bar even when it does not fit', () => {
		expect(dockSideBars(['primarySideBar'], 640)).toEqual(new Set(['primarySideBar']));
		expect(dockSideBars(['primarySideBar', 'secondarySideBar'], 640)).toEqual(
			new Set(['secondarySideBar'])
		);
	});

	it('docks nothing when no side bar is open', () => {
		expect(dockSideBars([], 1920)).toEqual(new Set());
	});
});
