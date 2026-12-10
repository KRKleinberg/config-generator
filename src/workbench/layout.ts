export type SideBar = 'primarySideBar' | 'secondarySideBar';
export type Part = SideBar | 'panel';

/** Layout sizes in CSS pixels. The workbench passes them to CSS as variables. */
export const sizes = {
	activityBar: 40,
	sideBar: 280,
	panel: 200,
	gap: 4,
	configMinWidth: 480,
	configMinHeight: 200
};

// Cards have a 1px edge, and parts that share a card are split by a 1px line.
const line = 1;

const sideBarWidth: Record<SideBar, number> = {
	primarySideBar: line + sizes.sideBar,
	secondarySideBar: sizes.gap + 2 * line + sizes.sideBar
};

/**
 * Picks the open side bars that fit beside a config at its minimum width. `open` lists them least
 * recently used first, and the most recently used get the room first.
 */
export function dockSideBars(open: readonly SideBar[], rowWidth: number): ReadonlySet<SideBar> {
	// Window margins, the activity bar's card, and the gap before the config.
	const fixed = 2 * sizes.gap + (sizes.activityBar + 2 * line) + sizes.gap;
	let room = rowWidth - fixed - sizes.configMinWidth;
	const docked = new Set<SideBar>();

	for (const sideBar of open.toReversed()) {
		if (sideBarWidth[sideBar] <= room) {
			docked.add(sideBar);
			room -= sideBarWidth[sideBar];
		}
	}
	return docked;
}

/** Whether the panel fits under a config at its minimum height. */
export function panelFits(rowHeight: number): boolean {
	return rowHeight - sizes.gap - sizes.panel >= sizes.configMinHeight;
}
