<script lang="ts">
	import { keyParts, keySeparator, type Command, type Mode } from './commands.ts';
	import { fuzzyMatch, highlight, type Segment } from './match.ts';

	let { commands, modes }: { commands: readonly Command[]; modes: readonly Mode[] } = $props();

	interface Row {
		segments: Segment[];
		/** What to type for a mode, shown after its label. */
		prefix: string;
		keys: string | undefined;
		/** Names the group the row starts, like `recently used`. */
		group: string;
		choose: () => void;
	}

	const separator = keySeparator();
	const historySize = 50;

	let popover = $state<HTMLDialogElement>();
	let input = $state<HTMLInputElement>();
	let query = $state('');
	let active = $state(0);
	// Commands run from the palette, most recent first, for this session only.
	let recent = $state.raw<Command[]>([]);

	const title = (command: Command) => `${command.category}: ${command.label}`;

	const sorted = $derived([...commands].sort((a, b) => title(a).localeCompare(title(b))));

	// A leading > asks for commands, as in VS Code. An empty box lists the modes.
	const commandMode = $derived(query.startsWith('>'));

	const rows = $derived.by((): Row[] => {
		if (query === '') return modes.map(modeRow);
		if (!commandMode) return [];
		const wanted = query.slice(1);
		const used = commandRows(recent, wanted, 'recently used');
		const others = sorted.filter((command) => !recent.includes(command));
		return [...used, ...commandRows(others, wanted, used.length > 0 ? 'other commands' : '')];
	});

	function modeRow(mode: Mode): Row {
		return {
			segments: [{ text: mode.label, matched: false }],
			prefix: mode.prefix,
			keys: mode.keys[0],
			group: '',
			choose: () => {
				query = mode.prefix;
				active = 0;
			}
		};
	}

	function commandRows(list: readonly Command[], wanted: string, group: string): Row[] {
		return list
			.flatMap((command) => {
				const matched = fuzzyMatch(wanted, title(command));
				return matched ? [{ command, segments: highlight(title(command), matched) }] : [];
			})
			.map(({ command, segments }, index) => ({
				segments,
				prefix: '',
				keys: command.keys[0],
				group: index === 0 ? group : '',
				choose: () => run(command)
			}));
	}

	/** Opens the palette under `source` with `text` typed, like `>` for commands. */
	export function open(source: HTMLElement, text: string) {
		if (!popover?.matches(':popover-open')) popover?.showPopover({ source });
		query = text;
		active = 0;
	}

	function run(command: Command) {
		recent = [command, ...recent.filter((other) => other !== command)].slice(0, historySize);
		popover?.hidePopover();
		command.run();
	}

	function onkeydown(event: KeyboardEvent) {
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		if (step !== 0) {
			event.preventDefault();
			if (rows.length > 0) active = (active + step + rows.length) % rows.length;
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (!event.repeat) rows[active]?.choose();
		}
	}

	$effect(() => {
		popover
			?.querySelector(`#palette-option-${String(active)}`)
			?.scrollIntoView({ block: 'nearest' });
	});
</script>

<dialog
	id="command-palette"
	class="palette"
	popover="auto"
	aria-label="Command Palette"
	bind:this={popover}
	onbeforetoggle={(event) => {
		if (event.newState !== 'open') return;
		query = '';
		active = 0;
	}}
	onpointerdown={(event) => {
		if (event.target !== input) event.preventDefault();
	}}
	onfocusout={(event) => {
		const next = event.relatedTarget;
		if (!(next instanceof Node && popover?.contains(next))) popover?.hidePopover();
	}}
>
	<input
		type="text"
		role="combobox"
		aria-label="Search"
		aria-autocomplete="list"
		aria-expanded={rows.length > 0}
		aria-controls="palette-list"
		aria-activedescendant={rows.length > 0 ? `palette-option-${String(active)}` : undefined}
		autocomplete="off"
		spellcheck="false"
		autofocus
		bind:this={input}
		bind:value={query}
		oninput={() => (active = 0)}
		{onkeydown}
	/>
	<ul id="palette-list" role="listbox" aria-label="Results" hidden={rows.length === 0}>
		{#each rows as row, index (index)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id="palette-option-{index}"
				role="option"
				aria-selected={index === active}
				class:divided={index > 0 && row.group !== ''}
				onpointermove={() => (active = index)}
				onclick={row.choose}
			>
				<span class="label">
					{#each row.segments as { text, matched }, at (at)}
						{#if matched}<span class="match">{text}</span>{:else}{text}{/if}
					{/each}
					{#if row.prefix}<span class="prefix">{row.prefix}</span>{/if}
				</span>
				{#if row.keys}
					<span class="keys">
						{#each keyParts(row.keys) as key, at (at)}
							{#if at > 0 && separator}<span class="separator">{separator}</span>{/if}<kbd>
								{key}
							</kbd>
						{/each}
					</span>
				{/if}
				{#if row.group}<span class="group">{row.group}</span>{/if}
			</li>
		{/each}
	</ul>
	{#if commandMode && rows.length === 0}
		<p class="empty">No matching commands</p>
	{/if}
</dialog>

<style>
	/* Over the search box, from its top edge, as wide as fits up to 600px. */
	.palette {
		inset: auto;
		position-area: center span-bottom;
		width: min(var(--size-palette), calc(100vw - 8px));
		margin: 0;
		padding: var(--size-card-inset);
		color: var(--color-text);
		background: var(--color-raised-glass);
		backdrop-filter: var(--glass-filter);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-card);
	}

	input {
		box-sizing: border-box;
		width: 100%;
		height: 26px;
		padding: 0 6px;
		font: inherit;
		color: inherit;
		text-box: trim-both cap alphabetic;
		background: var(--color-surface);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-control);
	}

	input:focus {
		outline: 1px solid var(--color-focus);
		outline-offset: -1px;
	}

	ul {
		max-height: min(440px, 60vh);
		margin: 4px 0 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}

	li {
		display: flex;
		gap: 8px;
		align-items: center;
		height: 22px;
		padding: 0 6px;
		white-space: nowrap;
		cursor: pointer;
		border-radius: var(--radius-control);
	}

	[aria-selected='true'] {
		background: var(--color-hover);
	}

	/* Muted text could fade into the highlight over bright content under the glass. */
	[aria-selected='true'] :is(.prefix, .keys, .group) {
		color: var(--color-text);
	}

	.divided {
		position: relative;
		margin-top: 5px;
	}

	/* The line between groups spans the row, like a separator in a menu. */
	.divided::before {
		position: absolute;
		inset: -3px 0 auto;
		border-top: 1px solid var(--color-raised-line);
		content: '';
	}

	/* Trimmed to the capitals, so text sits in the middle of its box whatever the font. */
	.label,
	.group,
	.separator {
		text-box: trim-both cap alphabetic;
	}

	.label {
		flex: 1;
		min-width: 0;
		overflow-x: clip;
		text-overflow: ellipsis;
	}

	.prefix,
	.group {
		color: var(--color-text-muted);
	}

	.prefix {
		margin-left: 6px;
	}

	.match {
		font-weight: 600;
		color: var(--color-match);
	}

	.keys {
		display: flex;
		gap: 2px;
		align-items: center;
		color: var(--color-text-muted);
	}

	kbd {
		box-sizing: border-box;
		min-width: 12px;
		height: 18px;
		padding: 0 4px;
		font: inherit;
		font-size: 11px;
		text-align: center;
		text-box: trim-both cap alphabetic;
		align-content: center;
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-key);
	}

	.empty {
		height: 22px;
		margin: 4px 0 0;
		padding: 0 6px;
		color: var(--color-text-muted);
		text-box: trim-both cap alphabetic;
		align-content: center;
	}
</style>
