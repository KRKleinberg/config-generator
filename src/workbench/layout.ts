export const parts = ['primarySideBar', 'panel', 'secondarySideBar'] as const;
export type Part = (typeof parts)[number];
export type SideBar = Exclude<Part, 'panel'>;

/** Layout sizes in CSS pixels. The workbench passes them to CSS as variables. */
export const sizes = {
	activityBar: 40,
	gap: 4,
	configMinWidth: 480,
	configMinHeight: 200
};

/** Side bar widths and the panel's height, before the user resizes them. */
export const defaultSizes: Record<Part, number> = {
	primarySideBar: 280,
	panel: 200,
	secondarySideBar: 280
};

export const minimumSizes: Record<Part, number> = {
	primarySideBar: 200,
	panel: 100,
	secondarySideBar: 200
};

// Cards have a 1px edge, and parts that share a card are split by a 1px line.
const line = 1;

// Window margins, the activity bar's card, and the gap before the config.
const fixedWidth = 2 * sizes.gap + (sizes.activityBar + 2 * line) + sizes.gap;

/** What a part adds to the layout besides its own size. */
export const frames: Record<Part, number> = {
	primarySideBar: line,
	panel: sizes.gap,
	secondarySideBar: sizes.gap + 2 * line
};

/**
 * Picks the open side bars that fit beside a config at its minimum width. `open` lists them least
 * recently used first, and the most recently used get the room first.
 */
export function dockSideBars(
	open: readonly SideBar[],
	rowWidth: number,
	widths: Readonly<Record<SideBar, number>>
): ReadonlySet<SideBar> {
	let room = rowWidth - fixedWidth - sizes.configMinWidth;
	const docked = new Set<SideBar>();

	for (const sideBar of open.toReversed()) {
		const width = frames[sideBar] + widths[sideBar];
		if (width <= room) {
			docked.add(sideBar);
			room -= width;
		}
	}
	return docked;
}

/** Whether the panel fits under a config at its minimum height. */
export function panelFits(rowHeight: number, panelHeight: number): boolean {
	return rowHeight - frames.panel - panelHeight >= sizes.configMinHeight;
}

/** The tallest the panel can get while the config keeps its minimum height. */
export function maxPanelHeight(rowHeight: number): number {
	return rowHeight - frames.panel - sizes.configMinHeight;
}

/** The widest a side bar can get alone beside a config at its minimum width. */
export function maxSideBarWidth(sideBar: SideBar, rowWidth: number): number {
	return rowWidth - fixedWidth - sizes.configMinWidth - frames[sideBar];
}

/**
 * The size a drag gives a part, kept between its minimum and maximum. Null once the drag goes past
 * half the minimum, which collapses the part.
 */
export function resize(start: number, delta: number, min: number, max: number): number | null {
	const size = Math.round(start + delta);
	if (size < min / 2) return null;
	return Math.min(Math.max(size, min), max);
}

/**
 * Side bar widths after dragging `sideBar` by `delta`, null for a collapsed one. Once the config is
 * at its minimum width, a docked side bar on the other side gives way down to its own minimum, and
 * collapses when pushed past half of it.
 */
export function resizeSideBar(
	sideBar: SideBar,
	delta: number,
	widths: Readonly<Record<SideBar, number>>,
	docked: ReadonlySet<SideBar>,
	rowWidth: number
): Record<SideBar, number | null> {
	const other = sideBar === 'primarySideBar' ? 'secondarySideBar' : 'primarySideBar';
	const alone = maxSideBarWidth(sideBar, rowWidth);
	const size = resize(widths[sideBar], delta, minimumSizes[sideBar], alone);
	const result: Record<SideBar, number | null> = {
		primarySideBar: widths.primarySideBar,
		secondarySideBar: widths.secondarySideBar
	};
	result[sideBar] = size;
	if (size === null || !docked.has(other)) return result;

	const shared = alone - frames[other];
	const otherSize = Math.min(widths[other], shared - size);
	const otherMin = minimumSizes[other];
	if (otherSize >= otherMin) {
		result[other] = otherSize;
	} else if (otherSize >= otherMin / 2) {
		result[sideBar] = shared - otherMin;
		result[other] = otherMin;
	} else {
		result[other] = null;
	}
	return result;
}

// How close to the default size counts as being at it.
const nearDefault = 4;

/**
 * What a double-click does to a part's size: away from the default it goes to the default and
 * saves the user's size; at the default it goes back to the saved size, which starts as the default.
 */
export function toggleDefaultSize(
	size: number,
	defaultSize: number,
	saved: number
): { size: number; saved: number } {
	if (Math.abs(size - defaultSize) > nearDefault) return { size: defaultSize, saved: size };
	return { size: saved, saved };
}
