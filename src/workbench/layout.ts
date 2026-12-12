export const parts = ['primarySideBar', 'panel', 'secondarySideBar'] as const;
export type Part = (typeof parts)[number];
export type SideBar = Exclude<Part, 'panel'>;

/**
 * Layout sizes in CSS pixels. The workbench passes the activity bar, gap and line to CSS as
 * variables; the config's minimum sizes apply only to how parts fit.
 */
export const sizes = {
	activityBar: 40,
	gap: 4,
	// Cards have an edge this wide, and parts that share a card are split by a line this wide.
	line: 1,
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

const { line } = sizes;

// Window margins, the activity bar's card, and the gap before the config.
const fixedWidth = 2 * sizes.gap + (sizes.activityBar + 2 * line) + sizes.gap;

/** What a part adds to the layout besides its own size. */
export const frames: Record<Part, number> = {
	primarySideBar: line,
	panel: sizes.gap,
	secondarySideBar: sizes.gap + 2 * line
};

/**
 * The side bars that stay open beside a config at its minimum width, and their widths. `open` lists
 * them least recently used first. A side bar closes when it can't fit even alone at its minimum
 * width, then the least recently used close until the rest fit at their minimum. Those shrink in the
 * same order, each down to its minimum before the next one gives way.
 */
export function fitSideBars(
	open: readonly SideBar[],
	rowWidth: number,
	widths: Readonly<Record<SideBar, number>>
): { open: SideBar[]; widths: Record<SideBar, number> } {
	const room = rowWidth - fixedWidth - sizes.configMinWidth;
	const total = (sideBars: readonly SideBar[], size: Readonly<Record<SideBar, number>>) =>
		sideBars.reduce((sum, sideBar) => sum + frames[sideBar] + size[sideBar], 0);

	let kept = open.filter((sideBar) => maxSideBarWidth(sideBar, rowWidth) >= minimumSizes[sideBar]);
	while (kept.length > 0 && total(kept, minimumSizes) > room) kept = kept.slice(1);

	const fitted = {
		primarySideBar: widths.primarySideBar,
		secondarySideBar: widths.secondarySideBar
	};
	let over = total(kept, widths) - room;
	for (const sideBar of kept) {
		if (over <= 0) break;
		const cut = Math.min(over, fitted[sideBar] - minimumSizes[sideBar]);
		fitted[sideBar] -= cut;
		over -= cut;
	}
	return { open: kept, widths: fitted };
}

/**
 * The panel's height under a config at its minimum height, shrunk to fit. Null when even its
 * minimum height doesn't fit.
 */
export function fitPanel(rowHeight: number, height: number): number | null {
	const max = maxPanelHeight(rowHeight);
	return max < minimumSizes.panel ? null : Math.min(height, max);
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
 * at its minimum width, a docked side bar on the other side gives way down to its own minimum. It
 * collapses when pushed past half of it, or when the dragged side bar has no room for its minimum.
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
	} else if (otherSize >= otherMin / 2 && shared - otherMin >= minimumSizes[sideBar]) {
		result[sideBar] = shared - otherMin;
		result[other] = otherMin;
	} else {
		result[other] = null;
	}
	return result;
}

// How close to the default size counts as being at it.
const nearDefault = 4;

/** The size a double-click goes back to, and the smaller size it went to when that one didn't fit. */
export interface SavedSize {
	readonly size: number;
	readonly cut: number | null;
}

/**
 * What a double-click does to a part's size: away from the default it goes to the default and
 * saves the user's size; at the default it goes back to the saved size, which starts as the default.
 * Neither goes past `max`: a larger default counts as `max`, and a larger saved size is cut to it
 * but kept for as long as the part stays at the cut size, unless it is near the default.
 */
export function toggleDefaultSize(
	size: number,
	defaultSize: number,
	saved: SavedSize,
	max: number
): { size: number; saved: SavedSize } {
	const target = Math.min(defaultSize, max);
	if (Math.abs(size - target) > nearDefault) {
		return { size: target, saved: size === saved.cut ? saved : { size, cut: null } };
	}
	const back = Math.min(saved.size, max);
	// A saved size near the default is no size of the user's, so a cut to it keeps nothing.
	const kept = Math.abs(saved.size - defaultSize) > nearDefault;
	return { size: back, saved: { size: saved.size, cut: kept && back < saved.size ? back : null } };
}

/**
 * The saved size after a drag that took the part as far as `moved` from its size at the start and
 * left it at `to`. Where the largest size that fits is well short of the default, a part dragged to
 * it would read as being at the default, so that size becomes the saved one.
 */
export function savedAfterDrag(
	moved: number,
	to: number,
	defaultSize: number,
	saved: SavedSize,
	max: number
): SavedSize {
	const target = Math.min(defaultSize, max);
	const atTarget = defaultSize - target > nearDefault && Math.abs(to - target) <= nearDefault;
	return atTarget && moved > nearDefault ? { size: to, cut: null } : saved;
}
