<script lang="ts">
	import icon16 from './assets/app-icon-16.png';
	import icon20 from './assets/app-icon-20.png';
	import icon24 from './assets/app-icon-24.png';
	import icon32 from './assets/app-icon-32.png';
	import iconVector from './assets/app-icon.svg';
	import { log } from './core/log.ts';
	import { tick } from 'svelte';
	import { devicePixelRatio } from 'svelte/reactivity/window';
	import {
		ariaKeys,
		commandFor,
		keyLabel,
		platformKeys,
		type Command,
		type Mode
	} from './workbench/commands.ts';
	import CommandPalette from './workbench/CommandPalette.svelte';
	import ConfigView from './workbench/ConfigView.svelte';
	import Keys from './workbench/Keys.svelte';
	import MenuBar from './workbench/MenuBar.svelte';
	import type { Menu } from './workbench/menus.ts';
	import {
		defaultSizes,
		fitPanel,
		fitSideBars,
		frames,
		maxPanelHeight,
		maxSideBarWidth,
		minimumSizes,
		parts,
		resize,
		resizeSideBar,
		savedAfterDrag,
		sizes,
		toggleDefaultSize,
		type Part,
		type SavedSize,
		type SideBar
	} from './workbench/layout.ts';
	import { previewConfig } from './workbench/preview.ts';

	// Open side bars, least recently used first.
	let sideBars = $state<SideBar[]>(['primarySideBar']);
	let panelOpen = $state(false);
	// An open part with no room beside the config, shown in its place.
	let covering = $state<Part | null>(null);
	let rowWidth = $state(0);
	let rowHeight = $state(0);
	const elements: Partial<Record<Part, HTMLElement>> = $state({});
	const tooltips: Partial<Record<Part, HTMLElement>> = $state({});
	// A clicked button's tooltip stays hidden until the pointer or focus leaves the button.
	let clicked: Part | null = null;
	// Focus that Tab didn't bring, such as focus a menu hands back, shows no tooltip until the
	// pointer comes onto the button or focus leaves it.
	let quietFocus: Part | null = null;
	// Whether Tab is down: the one key that moves focus to a layout button on purpose.
	let tabbing = false;
	// Up to 2x, the drawing made for the display scale keeps the icon's edges sharp; past that, the
	// vector does. A srcset can't choose: Chromium takes the largest data URL there whatever the scale.
	const appIcon = $derived.by(() => {
		const scale = devicePixelRatio.current ?? 1;
		if (scale > 2) return iconVector;
		if (scale >= 1.75) return icon32;
		if (scale >= 1.375) return icon24;
		if (scale >= 1.125) return icon20;
		return icon16;
	});
	const partSizes = $state({ ...defaultSizes });
	// Sizes a double-click on a sash goes back to from the default size.
	const savedSizes: Record<Part, SavedSize> = {
		primarySideBar: { size: defaultSizes.primarySideBar, cut: null },
		secondarySideBar: { size: defaultSizes.secondarySideBar, cut: null },
		panel: { size: defaultSizes.panel, cut: null }
	};

	// The layout a resize starts from.
	interface Layout {
		sizes: Record<Part, number>;
		sideBars: SideBar[];
		panelOpen: boolean;
		docked: ReadonlySet<SideBar>;
		shown: Record<Part, boolean>;
	}

	let drag = $state.raw<{
		part: Part;
		pointer: number;
		origin: number;
		from: Layout;
		moved: number;
	} | null>(null);

	const docked = $derived(new Set(sideBars.filter((sideBar) => sideBar !== covering)));
	const shown = $derived<Record<Part, boolean>>({
		primarySideBar: sideBars.includes('primarySideBar'),
		// The panel sits under the config, so a side bar in the config's place hides it too.
		panel: panelOpen && (covering === null || covering === 'panel'),
		secondarySideBar: sideBars.includes('secondarySideBar')
	});

	$effect(() => {
		if (covering) elements[covering]?.focus();
	});

	function use(sideBar: SideBar) {
		if (sideBars.at(-1) === sideBar) return;
		sideBars = [...sideBars.filter((open) => open !== sideBar), sideBar];
	}

	function setOpen(part: Part, open: boolean) {
		if (part === 'panel') panelOpen = open;
		else if (open) use(part);
		else if (sideBars.includes(part)) sideBars = sideBars.filter((other) => other !== part);
	}

	// Parts that run out of room shrink for good, and close when even their minimum size doesn't fit.
	// A covering part moves beside the config once it fits there without closing another part.
	function fit() {
		if (covering !== null && fitsBeside(covering)) covering = null;
		const fitted = fitSideBars([...docked], rowWidth, partSizes);
		sideBars = sideBars.filter((sideBar) => sideBar === covering || fitted.open.includes(sideBar));
		partSizes.primarySideBar = fitted.widths.primarySideBar;
		partSizes.secondarySideBar = fitted.widths.secondarySideBar;
		if (!panelOpen || covering === 'panel') return;
		const height = fitPanel(rowHeight, partSizes.panel);
		if (height === null) panelOpen = false;
		else partSizes.panel = height;
	}

	function fitToRow(row: HTMLElement) {
		const observer = new ResizeObserver(() => {
			rowWidth = row.clientWidth;
			rowHeight = row.clientHeight;
			fit();
		});
		observer.observe(row);
		return () => observer.disconnect();
	}

	function toggle(part: Part) {
		// A drag puts back the layout it started from on every move.
		if (drag) return;
		if (shown[part]) {
			if (covering === part) covering = null;
			setOpen(part, false);
			// Closing a part can make room for a covering one.
			fit();
		} else {
			setOpen(part, true);
			// A side bar that fits docks beside a covering part. The panel sits under the config, so
			// one that fits ends the cover.
			if (!hasRoom(part)) covering = part;
			else if (part === 'panel') covering = null;
			fit();
		}
	}

	function fitsBeside(part: Part) {
		if (part === 'panel') return hasRoom(part);
		return fitSideBars(sideBars, rowWidth, partSizes).open.length === sideBars.length;
	}

	function hasRoom(part: Part) {
		const max = part === 'panel' ? maxPanelHeight(rowHeight) : maxSideBarWidth(part, rowWidth);
		return max >= minimumSizes[part];
	}

	// A hidden part opens by dragging the edge it sits behind. The secondary side bar's edge is the
	// window's, so it opens from its button only.
	function resizable(part: Part) {
		if (drag?.part === part) return true;
		if (covering !== null) return false;
		return shown[part] || (part !== 'secondarySideBar' && hasRoom(part));
	}

	function currentLayout(): Layout {
		return { sizes: { ...partSizes }, sideBars: [...sideBars], panelOpen, docked, shown };
	}

	function restore(layout: Layout) {
		Object.assign(partSizes, layout.sizes);
		sideBars = [...layout.sideBars];
		panelOpen = layout.panelOpen;
	}

	// A hidden part starts short by its frame, so once open its edge stays under the pointer.
	function startSize(part: Part, from: Layout) {
		return from.shown[part] ? from.sizes[part] : -frames[part];
	}

	// Counting from the start of the drag lets a part collapsed on the way reopen when it comes back.
	function resizeBy(part: Part, delta: number, from: Layout) {
		restore(from);
		const start = startSize(part, from);
		const result: Partial<Record<Part, number | null>> =
			part === 'panel'
				? { panel: resize(start, delta, minimumSizes.panel, maxPanelHeight(rowHeight)) }
				: resizeSideBar(part, delta, { ...from.sizes, [part]: start }, from.docked, rowWidth);
		if (result[part] === null && !from.shown[part]) return;

		for (const changed of parts) {
			const size = result[changed];
			// A collapsed part reopens later at the size it had before.
			if (size === null) setOpen(changed, false);
			else if (size !== undefined) partSizes[changed] = size;
		}
		if (result[part] !== null) setOpen(part, true);
	}

	// A drag follows the pointer that started it, and other pointers do nothing until it ends.
	function startResize(event: PointerEvent & { currentTarget: HTMLElement }, part: Part) {
		if (event.button !== 0) return;
		// Keeps the drag, and a press beside it, from selecting text.
		event.preventDefault();
		if (drag) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		drag = {
			part,
			pointer: event.pointerId,
			origin: part === 'panel' ? event.clientY : event.clientX,
			from: currentLayout(),
			moved: 0
		};
	}

	function moveResize(event: PointerEvent) {
		if (event.pointerId !== drag?.pointer) return;
		const { part, origin, from } = drag;
		// Each part grows away from the config.
		const delta =
			part === 'panel'
				? origin - event.clientY
				: part === 'primarySideBar'
					? event.clientX - origin
					: origin - event.clientX;
		resizeBy(part, delta, from);
		// How far the part got from where it started, which it may have come back to.
		if (shown[part]) {
			drag.moved = Math.max(drag.moved, Math.abs(partSizes[part] - startSize(part, from)));
		}
	}

	function endResize(event: PointerEvent) {
		if (event.pointerId !== drag?.pointer) return;
		const { part, moved } = drag;
		if (shown[part]) {
			savedSizes[part] = savedAfterDrag(
				moved,
				partSizes[part],
				defaultSizes[part],
				savedSizes[part],
				largestSize(part)
			);
		}
		drag = null;
		// Each move puts back the layout the drag started from, which may no longer fit the window.
		fit();
	}

	// Grips on the sashes show while the pointer moves, and fade once it rests.
	let gripsShown = $state(false);
	let gripTimer: ReturnType<typeof setTimeout> | undefined;

	function showGrips() {
		gripsShown = true;
		clearTimeout(gripTimer);
		gripTimer = setTimeout(() => (gripsShown = false), 1000);
	}

	function toggleSize(part: Part) {
		if (!shown[part]) return;
		const { size, saved } = toggleDefaultSize(
			partSizes[part],
			defaultSizes[part],
			savedSizes[part],
			largestSize(part)
		);
		savedSizes[part] = saved;
		resizeBy(part, size - partSizes[part], currentLayout());
	}

	// The largest size a part can take while the config, and a docked side bar on the other side, keep
	// their minimum size.
	function largestSize(part: Part) {
		if (part === 'panel') return maxPanelHeight(rowHeight);
		const other = part === 'primarySideBar' ? 'secondarySideBar' : 'primarySideBar';
		const max = maxSideBarWidth(part, rowWidth);
		return docked.has(other) ? max - frames[other] - minimumSizes[other] : max;
	}

	interface Icon {
		divider: string;
		pane: string;
	}

	// Icon paths on a 16 px grid: the divider, and the pane that fills while the part shows. A part
	// covering the config fills most of the frame.
	const toggles: Record<Part, { label: string; keys: string; icon: Icon; coverIcon: Icon }> = {
		primarySideBar: {
			label: 'Primary Side Bar',
			keys: platformKeys('Mod+B'),
			icon: { divider: 'M5.5 2v12', pane: 'M2 2h3v12H2z' },
			coverIcon: { divider: 'M10.5 2v12', pane: 'M2 2h8v12H2z' }
		},
		panel: {
			label: 'Panel',
			keys: platformKeys('Mod+J'),
			icon: { divider: 'M2 10.5h12', pane: 'M2 11h12v3H2z' },
			coverIcon: { divider: 'M2 5.5h12', pane: 'M2 6h12v8H2z' }
		},
		secondarySideBar: {
			label: 'Secondary Side Bar',
			keys: platformKeys('Mod+Alt+B'),
			icon: { divider: 'M10.5 2v12', pane: 'M11 2h3v12h-3z' },
			coverIcon: { divider: 'M5.5 2v12', pane: 'M6 2h8v12H6z' }
		}
	};

	let palette = $state<{ open: (source: HTMLElement, text: string) => void }>();
	let search = $state<HTMLElement>();
	let fileInput = $state<HTMLInputElement>();
	let configView = $state<{ focus: () => void }>();
	// The template file open in the Config card, kept in memory only.
	let opened = $state<{ name: string; config: string } | null>(null);

	const openFile: Command = {
		category: 'File',
		label: 'Open File...',
		keys: [platformKeys('Mod+O')],
		run: () => fileInput?.click()
	};

	// A file opened while another is open takes its place.
	async function openTemplate(input: HTMLInputElement) {
		const [file] = input.files ?? [];
		// Lets the same file be chosen again, to read it again.
		input.value = '';
		if (!file) return;
		try {
			opened = { name: file.name, config: previewConfig(await file.text()) };
		} catch (error) {
			log.error(`Could not open ${file.name}`, error);
			return;
		}
		// The config shows the file, so a part covering it closes.
		if (covering) toggle(covering);
		await tick();
		configView?.focus();
	}

	const showAllCommands: Command = {
		category: 'View',
		label: 'Show All Commands',
		keys: [platformKeys('Mod+Shift+P'), 'F1'],
		run: () => {
			if (search) palette?.open(search, '>');
		}
	};

	function toggleCommand(part: Part): Command {
		const { label, keys } = toggles[part];
		return { category: 'View', label: `Toggle ${label}`, keys: [keys], run: () => toggle(part) };
	}

	const toggleCommands: Record<Part, Command> = {
		primarySideBar: toggleCommand('primarySideBar'),
		panel: toggleCommand('panel'),
		secondarySideBar: toggleCommand('secondarySideBar')
	};

	const commands: Command[] = [openFile, ...Object.values(toggleCommands), showAllCommands];

	// What an empty Config card suggests, as VS Code's empty editor does.
	const hints = [
		{ label: 'Open File', command: openFile },
		{ label: 'Show All Commands', command: showAllCommands }
	];

	const menus: Menu[] = [
		{ label: '&File', groups: [[{ label: '&Open File...', command: openFile }]] },
		{
			label: '&View',
			groups: [
				[{ label: '&Command Palette...', command: showAllCommands }],
				[
					{
						label: '&Primary Side Bar',
						command: toggleCommands.primarySideBar,
						checked: () => shown.primarySideBar
					},
					{
						label: '&Secondary Side Bar',
						command: toggleCommands.secondarySideBar,
						checked: () => shown.secondarySideBar
					},
					{ label: 'P&anel', command: toggleCommands.panel, checked: () => shown.panel }
				]
			]
		}
	];

	const modes: Mode[] = [
		{ prefix: '>', label: 'Show and Run Commands', keys: showAllCommands.keys }
	];

	function onkeydown(event: KeyboardEvent) {
		// Autofill can send keydown events that aren't KeyboardEvents.
		if (!(event instanceof KeyboardEvent)) return;
		tabbing = event.key === 'Tab';
		// Holding Enter or Space on a button clicks it once, as holding a shortcut runs it once.
		const activates = event.key === 'Enter' || event.key === ' ';
		if (event.repeat && activates && event.target instanceof HTMLButtonElement) {
			event.preventDefault();
		}
		const command = commandFor(commands, event);
		if (!command) return;
		event.preventDefault();
		if (!event.repeat) command.run();
	}
</script>

<svelte:window
	onpointermove={showGrips}
	{onkeydown}
	onkeyup={() => (tabbing = false)}
	onblur={() => (tabbing = false)}
/>

<div
	class="workbench"
	style:--size-activity-bar="{sizes.activityBar}px"
	style:--size-primary-side-bar="{partSizes.primarySideBar}px"
	style:--size-secondary-side-bar="{partSizes.secondarySideBar}px"
	style:--size-panel="{partSizes.panel}px"
	style:--size-gap="{sizes.gap}px"
	style:--size-line="{sizes.line}px"
	style:cursor={drag && (drag.part === 'panel' ? 'ns-resize' : 'ew-resize')}
	class:resizing={drag !== null}
	class:grips={gripsShown}
>
	{#snippet sash(part: Part)}
		<div
			class="sash {part === 'panel' ? 'horizontal' : 'vertical'}"
			class:active={drag?.part === part}
			class:no-grip={part === 'panel' && !shown.panel}
			role="separator"
			aria-hidden="true"
			hidden={!resizable(part)}
			onpointerdown={(event) => startResize(event, part)}
			onpointermove={moveResize}
			onpointerup={endResize}
			onpointercancel={endResize}
			onlostpointercapture={endResize}
			ondblclick={() => toggleSize(part)}
		></div>
	{/snippet}
	<header class="top-bar">
		<h1 class="visually-hidden">Config Generator</h1>
		<div class="start">
			<img
				src={appIcon}
				width="16"
				height="16"
				alt=""
				draggable="false"
				oncontextmenu={(event) => event.preventDefault()}
			/>
			<MenuBar {menus} />
		</div>
		<button type="button" class="search" popovertarget="command-palette" bind:this={search}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
				<circle cx="7" cy="7" r="4.5" />
				<path d="M10.5 10.5 14 14" />
			</svg>
			<span>Search</span>
		</button>
		<CommandPalette bind:this={palette} {commands} {modes} />
		<div class="layout-controls">
			{#each parts as part (part)}
				{@const { label, keys, icon, coverIcon } = toggles[part]}
				{@const { divider, pane } = covering === part ? coverIcon : icon}
				<button
					type="button"
					aria-label={label}
					aria-pressed={shown[part]}
					aria-keyshortcuts={ariaKeys(keys)}
					interestfor="{part}-tooltip"
					onclick={() => {
						toggle(part);
						clicked = part;
						tooltips[part]?.hidePopover();
					}}
					onfocus={() => {
						if (!tabbing) quietFocus = part;
					}}
					onpointerenter={() => (quietFocus = null)}
					onpointerleave={() => (clicked = null)}
					onblur={() => {
						clicked = null;
						quietFocus = null;
					}}
				>
					<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
						<rect x="1.5" y="1.5" width="13" height="13" rx="2" />
						<path d={divider} />
						<path class="pane" d={pane} />
					</svg>
				</button>
				<div
					id="{part}-tooltip"
					class="tooltip"
					popover="hint"
					bind:this={tooltips[part]}
					oninterest={(event) => {
						if (clicked === part || quietFocus === part) event.preventDefault();
					}}
				>
					Toggle {label} ({keyLabel(keys)})
				</div>
			{/each}
		</div>
	</header>
	<div class="cards" {@attach fitToRow}>
		<div class="card primary">
			<nav class="activity-bar" aria-label="Activity Bar">Activity bar</nav>
			<div
				class="primary-side-bar"
				class:cover={covering === 'primarySideBar'}
				role={covering === 'primarySideBar' ? 'main' : 'complementary'}
				aria-label="Primary Side Bar"
				tabindex="-1"
				hidden={!shown.primarySideBar}
				bind:this={elements.primarySideBar}
				onpointerdown={() => use('primarySideBar')}
				onfocusin={() => use('primarySideBar')}
			>
				Primary side bar
			</div>
		</div>
		{@render sash('primarySideBar')}
		<div class="center" hidden={covering !== null && covering !== 'panel'}>
			<main class="card editor" aria-label="Config" hidden={covering === 'panel'}>
				<div class="tabs">
					{#if opened}
						<div class="tab-list" role="tablist" aria-label="Open Files">
							<div
								class="tab"
								id="config-tab"
								role="tab"
								aria-selected="true"
								aria-controls="config-panel"
							>
								<span>{opened.name}</span>
							</div>
						</div>
					{/if}
				</div>
				{#if opened}
					<div class="config" id="config-panel" role="tabpanel" aria-labelledby="config-tab">
						<ConfigView text={opened.config} bind:this={configView} />
					</div>
				{:else}
					<div class="config">
						<dl class="hint">
							{#each hints as { label, command } (label)}
								{@const [keys] = command.keys}
								<div>
									<dt>{label}</dt>
									<dd>
										{#if keys}<Keys {keys} />{/if}
									</dd>
								</div>
							{/each}
						</dl>
					</div>
				{/if}
			</main>
			{@render sash('panel')}
			<section
				class="card panel"
				class:cover={covering === 'panel'}
				role={covering === 'panel' ? 'main' : undefined}
				aria-label="Panel"
				tabindex="-1"
				hidden={!shown.panel}
				bind:this={elements.panel}
			>
				Panel
			</section>
		</div>
		{@render sash('secondarySideBar')}
		<div class="card secondary" hidden={!shown.secondarySideBar}>
			<div
				class="secondary-side-bar"
				class:cover={covering === 'secondarySideBar'}
				role={covering === 'secondarySideBar' ? 'main' : 'complementary'}
				aria-label="Secondary Side Bar"
				tabindex="-1"
				bind:this={elements.secondarySideBar}
				onpointerdown={() => use('secondarySideBar')}
				onfocusin={() => use('secondarySideBar')}
			>
				Secondary side bar
			</div>
		</div>
	</div>
	<footer class="status-bar">Status bar</footer>
	<input
		type="file"
		hidden
		bind:this={fileInput}
		onchange={(event) => void openTemplate(event.currentTarget)}
	/>
</div>

<style>
	.workbench {
		display: grid;
		grid-template-rows: var(--size-top-bar) minmax(0, 1fr) var(--size-status-bar);
		height: 100dvh;
		overflow: hidden;
		color: var(--color-text-muted);
	}

	.top-bar {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		padding-inline: 8px;
	}

	.start {
		display: flex;
		align-items: center;
	}

	/* Its left edge, 12px in, falls on a whole device pixel at 1.25x and 1.5x too. */
	.start img {
		display: block;
		margin-inline: 4px 8px;
	}

	.search {
		display: flex;
		gap: 6px;
		align-items: center;
		/* Narrower than the Command Palette that opens over it, so its corners stay inside the
		   palette's rounder ones. */
		width: min(calc(var(--size-palette) - 2 * (var(--size-card-inset) + 1px)), 40vw);
		height: 24px;
		padding: 0 8px;
		font: inherit;
		color: var(--color-text-muted);
		cursor: pointer;
		background: var(--color-raised);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-control);
	}

	.search:hover {
		color: var(--color-text);
	}

	.search span {
		text-box: trim-both cap alphabetic;
	}

	.layout-controls {
		display: flex;
		gap: 4px;
		justify-self: end;
	}

	.layout-controls button {
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		padding: 0;
		color: var(--color-text);
		cursor: pointer;
		background: none;
		border: 0;
		border-radius: var(--radius-control);
		interest-delay: 0.5s 0.1s;
	}

	.layout-controls button:hover {
		background: var(--color-hover);
	}

	/* Once one tooltip shows, the next one shows at once. */
	.layout-controls:has(:interest-source) button {
		interest-delay-start: 0s;
	}

	/* Under its button, and 4px inside the window. */
	.tooltip {
		box-sizing: border-box;
		inset: auto;
		position-area: bottom;
		position-try-fallbacks: flip-block;
		height: 22px;
		margin: 4px;
		padding: 0 8px;
		text-box: trim-both cap alphabetic;
		align-content: center;
		color: var(--color-text);
		white-space: nowrap;
		background: var(--color-raised-glass);
		backdrop-filter: var(--glass-filter);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-control);
		pointer-events: none;
	}

	svg {
		fill: none;
		stroke: currentColor;
	}

	.pane {
		stroke: none;
	}

	[aria-pressed='true'] .pane {
		fill: currentColor;
	}

	.cards {
		display: flex;
		gap: var(--size-gap);
		padding-inline: var(--size-gap);
	}

	.center {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--size-gap);
		min-width: 0;
	}

	.card {
		overflow: hidden;
		background: var(--color-surface);
		border: var(--size-line) solid var(--color-line);
		border-radius: var(--radius-card);
	}

	/* Parts that share a card are split by the line color showing through a gap. */
	.primary,
	.editor {
		gap: var(--size-line);
		background: var(--color-line);
	}

	.primary,
	.secondary {
		display: flex;
		flex: none;
	}

	.editor {
		display: grid;
		flex: 1;
		grid-template-rows: var(--size-tab-bar) minmax(0, 1fr);
		min-height: 0;
	}

	.activity-bar,
	.primary-side-bar,
	.panel,
	.secondary-side-bar,
	.status-bar {
		display: grid;
		place-items: center;
		background: var(--color-surface);
	}

	.tabs,
	.config {
		min-width: 0;
		background: var(--color-surface);
	}

	.tab-list {
		display: flex;
		min-width: 0;
	}

	/* One line taller than the tab bar, so it covers the line under it and joins the config. */
	.tab {
		position: relative;
		display: flex;
		align-items: center;
		min-width: 0;
		height: calc(var(--size-tab-bar) + var(--size-line));
		padding: 0 12px;
		color: var(--color-text);
		white-space: nowrap;
		background: var(--color-surface);
		border-right: var(--size-line) solid var(--color-line);
	}

	.tab span {
		min-width: 0;
		overflow-x: clip;
		text-overflow: ellipsis;
		text-box: trim-both cap alphabetic;
	}

	.config {
		display: grid;
		grid-template: minmax(0, 1fr) / minmax(0, 1fr);
	}

	/* Labels right-aligned against their keys, as on VS Code's empty editor. */
	.hint {
		display: grid;
		grid-template-columns: auto auto;
		gap: 8px 12px;
		place-self: center;
		align-items: center;
		margin: 0;
		color: var(--color-text-muted);
	}

	.hint div {
		display: contents;
	}

	.hint dt {
		text-align: right;
		text-box: trim-both cap alphabetic;
	}

	.hint dd {
		margin: 0;
	}

	.activity-bar {
		flex: none;
		width: var(--size-activity-bar);
		writing-mode: vertical-rl;
	}

	.primary-side-bar,
	.secondary-side-bar {
		flex: none;
	}

	.primary-side-bar {
		width: var(--size-primary-side-bar);
	}

	.secondary-side-bar {
		width: var(--size-secondary-side-bar);
	}

	.panel {
		flex: none;
		height: var(--size-panel);
	}

	/* Sashes sit in the gaps between parts without taking room of their own. */
	.sash {
		/* Above the status bar, where the panel's sash sits while the panel is hidden. */
		position: relative;
		z-index: 1;
		display: grid;
		flex: none;
		place-items: center;
		/* Round ends on the hover line. */
		border-radius: calc(var(--size-gap) / 2);
		touch-action: none;
		transition: background-color 0.1s ease-out;
	}

	.vertical {
		width: var(--size-gap);
		margin-inline: calc(-1 * var(--size-gap));
		cursor: ew-resize;
	}

	.horizontal {
		height: var(--size-gap);
		margin-block: calc(-1 * var(--size-gap));
		cursor: ns-resize;
	}

	/* Three 2px dots, 5px apart. */
	.sash::after {
		width: 2px;
		height: 2px;
		content: '';
		background: var(--color-grip);
		border-radius: 50%;
		opacity: 0;
		transition: opacity 0.2s ease-out;
	}

	.vertical::after {
		box-shadow:
			0 -5px var(--color-grip),
			0 5px var(--color-grip);
	}

	.horizontal::after {
		box-shadow:
			-5px 0 var(--color-grip),
			5px 0 var(--color-grip);
	}

	.grips .sash::after {
		opacity: 1;
	}

	/* The hidden panel's sash borders the status bar rather than a gap. */
	.no-grip::after {
		display: none;
	}

	/* The line takes the grip's place once the pointer rests on a sash, and at once in a drag. */
	.sash:hover {
		background: var(--color-sash);
		transition-delay: 0.3s;
	}

	.grips .sash:hover::after {
		opacity: 0;
		transition-delay: 0.3s;
	}

	.sash.active {
		background: var(--color-sash);
		transition-delay: 0s;
	}

	.grips .sash.active::after {
		opacity: 0;
		transition-delay: 0s;
	}

	/* The pointer can run ahead of the sash, so the whole workbench keeps the resize cursor. */
	.resizing :global(*) {
		cursor: inherit !important;
	}

	/* A part that covers the config takes the config's room. */
	.cover,
	.card:has(> .cover) {
		flex: 1;
	}
</style>
