<script lang="ts">
	import { dockSideBars, sizes, type Part, type SideBar } from './workbench/layout.ts';

	// Open side bars, least recently used first.
	let sideBars = $state<SideBar[]>(['primarySideBar']);
	let panelOpen = $state(false);
	let rowWidth = $state(0);

	const docked = $derived(dockSideBars(sideBars, rowWidth));
	const shown = $derived<Record<Part, boolean>>({
		primarySideBar: docked.has('primarySideBar'),
		panel: panelOpen,
		secondarySideBar: docked.has('secondarySideBar')
	});

	function use(sideBar: SideBar) {
		if (sideBars.at(-1) === sideBar) return;
		sideBars = [...sideBars.filter((open) => open !== sideBar), sideBar];
	}

	function toggle(part: Part) {
		if (part === 'panel') panelOpen = !panelOpen;
		else if (shown[part]) sideBars = sideBars.filter((open) => open !== part);
		else use(part);
	}

	// Icon paths on a 16 px grid: the divider, and the pane that fills while the part shows.
	const toggles: { part: Part; label: string; divider: string; pane: string }[] = [
		{
			part: 'primarySideBar',
			label: 'Primary Side Bar',
			divider: 'M5.5 2v12',
			pane: 'M2 2h3v12H2z'
		},
		{
			part: 'panel',
			label: 'Panel',
			divider: 'M2 10.5h12',
			pane: 'M2 11h12v3H2z'
		},
		{
			part: 'secondarySideBar',
			label: 'Secondary Side Bar',
			divider: 'M10.5 2v12',
			pane: 'M11 2h3v12h-3z'
		}
	];
</script>

<div
	class="workbench"
	style:--size-activity-bar="{sizes.activityBar}px"
	style:--size-side-bar="{sizes.sideBar}px"
	style:--size-panel="{sizes.panel}px"
	style:--size-gap="{sizes.gap}px"
>
	<header class="top-bar">
		<h1 class="visually-hidden">Config Generator</h1>
		<span>Menus</span>
		<span class="search">Search</span>
		<div class="layout-controls">
			{#each toggles as { part, label, divider, pane } (part)}
				<button
					type="button"
					aria-label={label}
					aria-pressed={shown[part]}
					onclick={() => toggle(part)}
				>
					<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
						<rect x="1.5" y="1.5" width="13" height="13" rx="2" />
						<path d={divider} />
						<path class="pane" d={pane} />
					</svg>
				</button>
			{/each}
		</div>
	</header>
	<div class="cards" bind:clientWidth={rowWidth}>
		<div class="card primary">
			<nav class="activity-bar" aria-label="Activity Bar">Activity bar</nav>
			<aside
				class="primary-side-bar"
				aria-label="Primary Side Bar"
				hidden={!shown.primarySideBar}
				onpointerdown={() => use('primarySideBar')}
				onfocusin={() => use('primarySideBar')}
			>
				Primary side bar
			</aside>
		</div>
		<div class="center">
			<main class="card editor">
				<div class="tabs">Tabs</div>
				<div class="config">Config</div>
			</main>
			<section class="card panel" aria-label="Panel" hidden={!shown.panel}>Panel</section>
		</div>
		<div class="card secondary" hidden={!shown.secondarySideBar}>
			<aside
				class="secondary-side-bar"
				aria-label="Secondary Side Bar"
				onpointerdown={() => use('secondarySideBar')}
				onfocusin={() => use('secondarySideBar')}
			>
				Secondary side bar
			</aside>
		</div>
	</div>
	<footer class="status-bar">Status bar</footer>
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

	.search {
		display: grid;
		place-items: center;
		width: min(600px, 40vw);
		height: 24px;
		background: var(--color-raised);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-card);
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
	}

	.layout-controls button:hover {
		background: var(--color-hover);
	}

	.layout-controls button:focus-visible {
		outline: 1px solid var(--color-focus);
		outline-offset: -1px;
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
		border: 1px solid var(--color-line);
		border-radius: var(--radius-card);
	}

	/* Parts that share a card are split by the line color showing through a 1px gap. */
	.primary,
	.editor {
		gap: 1px;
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
	.tabs,
	.config,
	.panel,
	.secondary-side-bar,
	.status-bar {
		display: grid;
		place-items: center;
		background: var(--color-surface);
	}

	.activity-bar {
		flex: none;
		width: var(--size-activity-bar);
		writing-mode: vertical-rl;
	}

	.primary-side-bar,
	.secondary-side-bar {
		flex: none;
		width: var(--size-side-bar);
	}

	.panel {
		flex: none;
		height: var(--size-panel);
	}
</style>
