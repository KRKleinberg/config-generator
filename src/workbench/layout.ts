export type SideBar = 'primarySideBar' | 'secondarySideBar';
export type Part = SideBar | 'panel';

/** Layout sizes in CSS pixels. The workbench passes them to CSS as variables. */
export const sizes = {
	activityBar: 40,
	sideBar: 280,
	panel: 200,
	gap: 4,
	configMinWidth: 480
};

// Cards have a 1px edge, and parts that share a card are split by a 1px line.
const line = 1;

const sideBarWidth: Record<SideBar, number> = {
	primarySideBar: line + sizes.sideBar,
	secondarySideBar: sizes.gap + 2 * line + sizes.sideBar
};

/**
 * Picks the open side bars that fit beside a config at its minimum width. `open` lists them least
 * recently used first; the most recently used always stays, and the rest fold from the oldest.
 */
export function dockSideBars(open: readonly SideBar[], rowWidth: number): ReadonlySet<SideBar> {
	// Window margins, the activity bar's card, and the gap before the config.
	const fixed = 2 * sizes.gap + (sizes.activityBar + 2 * line) + sizes.gap;
	let room = rowWidth - fixed - sizes.configMinWidth;
	const docked = new Set<SideBar>();

	for (const sideBar of open.toReversed()) {
		if (docked.size === 0 || sideBarWidth[sideBar] <= room) {
			docked.add(sideBar);
			room -= sideBarWidth[sideBar];
		}
	}
	return docked;
}
