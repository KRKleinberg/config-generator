<div class="workbench">
	<header class="top-bar">
		<h1 class="visually-hidden">Config Generator</h1>
		<span>Menus</span>
		<span class="search">Search</span>
	</header>
	<div class="cards">
		<div class="card primary">
			<nav class="activity-bar" aria-label="Activity bar">Activity bar</nav>
			<aside class="primary-side-bar" aria-label="Primary side bar">Primary side bar</aside>
		</div>
		<main class="card editor">
			<div class="tabs">Tabs</div>
			<div class="config">Config</div>
		</main>
		<section class="card panel" aria-label="Panel">Panel</section>
		<aside class="card secondary-side-bar" aria-label="Secondary side bar">
			Secondary side bar
		</aside>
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

	.cards {
		display: grid;
		grid-template:
			'primary editor secondary-side-bar' minmax(0, 1fr)
			'primary panel secondary-side-bar' var(--size-panel)
			/ calc(var(--size-activity-bar) + var(--size-side-bar)) minmax(0, 1fr)
			var(--size-side-bar);
		gap: var(--size-gap);
		padding-inline: var(--size-gap);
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
		display: grid;
		gap: 1px;
		background: var(--color-line);
	}

	.primary {
		grid-area: primary;
		grid-template-columns: var(--size-activity-bar) minmax(0, 1fr);
	}

	.editor {
		grid-area: editor;
		grid-template-rows: var(--size-tab-bar) minmax(0, 1fr);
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
		writing-mode: vertical-rl;
	}

	.panel {
		grid-area: panel;
	}

	.secondary-side-bar {
		grid-area: secondary-side-bar;
	}
</style>
