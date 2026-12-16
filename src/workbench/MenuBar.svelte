<script lang="ts">
	import { ariaKeys, commandFor, keyLabel, keyName, mac } from './commands.ts';
	import { findMnemonic, mnemonic, type Menu, type MenuItem } from './menus.ts';

	let { menus }: { menus: readonly Menu[] } = $props();

	let bar = $state<HTMLElement>();
	const titles: HTMLElement[] = $state([]);
	const popups: HTMLElement[] = $state([]);
	let open = $state<number | null>(null);
	// The open menu sits under its title, joined to it as a tab, unless it had to flip to fit.
	let joined = $state(false);
	let titleWidth = $state(0);
	// The title that Tab and the arrow keys reach.
	let current = $state(0);
	// Focus is on a title or in a menu.
	let active = $state(false);
	let altHeld = $state(false);
	let usingKeys = $state(false);
	// Alt pressed with no other key or click since, so letting go of it moves focus to the menu bar.
	let altAlone = false;
	// The element focused last outside the menu bar and popovers, where focus goes back to.
	let returnTo: HTMLElement | null = null;
	// The key that ran an item or closed a menu, whose repeats are ignored while it is held.
	let heldKey = '';

	const labels = $derived(menus.map((menu) => menu.label));
	const items = $derived(menus.map((menu) => menu.groups.flat()));
	const commands = $derived(items.flat().map((item) => item.command));
	// Mnemonics show while Alt is held, and while the keyboard is used in the menu bar.
	const underlined = $derived(!mac && (altHeld || (usingKeys && active)));

	function elementsOf(index: number): HTMLElement[] {
		return [...(popups[index]?.querySelectorAll<HTMLElement>('.item') ?? [])];
	}

	function focusTitle(index: number) {
		current = index;
		titles[index]?.focus();
	}

	/** Opens a menu and focuses the menu itself, for the pointer, or its first or last item. */
	function openMenu(index: number, focus: 'menu' | 'first' | 'last') {
		const popup = popups[index];
		const title = titles[index];
		if (!popup || !title) return;
		const previous = open;
		if (previous !== index) popup.showPopover({ source: title });
		open = index;
		current = index;
		measure();
		const elements = elementsOf(index);
		const target = focus === 'menu' ? popup : focus === 'first' ? elements[0] : elements.at(-1);
		target?.focus();
		// Focus moves first, so hiding the other menu doesn't send it back where that menu opened from.
		if (previous !== null && previous !== index) popups[previous]?.hidePopover();
	}

	function measure() {
		const popup = open === null ? undefined : popups[open];
		const title = open === null ? undefined : titles[open];
		if (!popup || !title) return;
		const box = title.getBoundingClientRect();
		titleWidth = box.width;
		// Only exactly under the title, up to layout rounding, or the edges would jog.
		joined = Math.abs(popup.getBoundingClientRect().left - box.left) < 0.01;
	}

	function hide() {
		if (open === null) return;
		const popup = popups[open];
		open = null;
		popup?.hidePopover();
	}

	function leave() {
		if (returnTo?.isConnected) returnTo.focus();
		const focused = document.activeElement;
		if (focused instanceof HTMLElement && bar?.contains(focused)) focused.blur();
		hide();
	}

	function run(item: MenuItem) {
		leave();
		item.command.run();
	}

	function runFromKey(event: KeyboardEvent, item: MenuItem) {
		heldKey = event.code;
		run(item);
	}

	function toggleFocus() {
		if (active) leave();
		else focusTitle(0);
	}

	function onTitlePointerDown(event: PointerEvent, index: number) {
		if (event.button !== 0) return;
		event.preventDefault();
		if (open === index) leave();
		else openMenu(index, 'menu');
	}

	function onTitleKeyDown(event: KeyboardEvent, index: number) {
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		const count = menus.length;
		switch (event.key) {
			case 'ArrowLeft':
				focusTitle((index - 1 + count) % count);
				break;
			case 'ArrowRight':
				focusTitle((index + 1) % count);
				break;
			case 'Home':
				focusTitle(0);
				break;
			case 'End':
				focusTitle(count - 1);
				break;
			case 'ArrowDown':
			case 'Enter':
			case ' ':
				if (!event.repeat) openMenu(index, 'first');
				break;
			case 'ArrowUp':
				openMenu(index, 'last');
				break;
			case 'Escape':
				if (event.repeat) break;
				heldKey = event.code;
				leave();
				break;
			default: {
				const found = mac ? -1 : findMnemonic(labels, keyName(event));
				if (found < 0) return;
				openMenu(found, 'first');
			}
		}
		usingKeys = true;
		event.preventDefault();
	}

	function onMenuKeyDown(event: KeyboardEvent, index: number) {
		if (event.ctrlKey || event.metaKey) return;
		const elements = elementsOf(index);
		const at = elements.findIndex((element) => element === document.activeElement);
		const count = menus.length;
		switch (event.key) {
			case 'ArrowDown':
				elements[(at + 1) % elements.length]?.focus();
				break;
			case 'ArrowUp':
				elements.at(at < 0 ? -1 : at - 1)?.focus();
				break;
			case 'Home':
				elements[0]?.focus();
				break;
			case 'End':
				elements.at(-1)?.focus();
				break;
			case 'ArrowLeft':
				if (count > 1) openMenu((index - 1 + count) % count, 'first');
				break;
			case 'ArrowRight':
				if (count > 1) openMenu((index + 1) % count, 'first');
				break;
			case 'Enter':
			case ' ': {
				const item = items[index]?.[at];
				if (item && !event.repeat) runFromKey(event, item);
				break;
			}
			case 'Escape':
				heldKey = event.code;
				titles[index]?.focus();
				hide();
				break;
			case 'Tab':
				// Tab goes on from the title, out of the menu bar.
				usingKeys = true;
				titles[index]?.focus();
				hide();
				return;
			default: {
				const menuItems = items[index] ?? [];
				const found =
					mac || event.shiftKey
						? -1
						: findMnemonic(
								menuItems.map((item) => item.label),
								keyName(event)
							);
				const item = menuItems[found];
				if (!item) return;
				if (!event.repeat) runFromKey(event, item);
			}
		}
		usingKeys = true;
		event.preventDefault();
	}

	function onfocusin() {
		active = true;
	}

	function onfocusout(event: FocusEvent) {
		const next = event.relatedTarget;
		if (next instanceof Node && bar?.contains(next)) return;
		// Another window took focus: the menu closes as with Esc, so focus comes back to its title.
		if (next === null && open !== null && !document.hasFocus()) {
			titles[open]?.focus();
			hide();
			return;
		}
		active = false;
		hide();
	}

	function onWindowFocusIn(event: FocusEvent) {
		// The element that took focus, also when it sits in a shadow root.
		const [target] = event.composedPath();
		if (!(target instanceof HTMLElement) || bar?.contains(target)) return;
		if (!target.closest('[popover]')) returnTo = target;
	}

	function onWindowFocusOut(event: FocusEvent) {
		if (event.relatedTarget !== null) return;
		// Focus that leaves for the page itself, not for another window, has nowhere to go back to.
		setTimeout(() => {
			if (document.hasFocus() && document.activeElement === document.body) returnTo = null;
		});
	}

	function onWindowKeyDownCapture(event: KeyboardEvent) {
		if (!(event instanceof KeyboardEvent)) return;
		if (event.repeat && event.code === heldKey) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		// A shortcut runs where focus was, as if the menu bar had been left first.
		if (active && commandFor(commands, event)) leave();
	}

	function onWindowKeyDown(event: KeyboardEvent) {
		// Autofill can send keydown events that aren't KeyboardEvents.
		if (!(event instanceof KeyboardEvent)) return;
		if (event.key === 'Alt') {
			altHeld = true;
			if (!event.repeat) altAlone = !event.ctrlKey && !event.metaKey && !event.shiftKey;
			return;
		}
		altAlone = false;
		if (mac || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key === 'F10' && !event.altKey) {
			event.preventDefault();
			usingKeys = true;
			if (!event.repeat) toggleFocus();
		} else if (event.altKey) {
			const found = findMnemonic(labels, keyName(event));
			if (found < 0) return;
			event.preventDefault();
			usingKeys = true;
			if (!event.repeat) openMenu(found, 'first');
		}
	}

	function onWindowKeyUp(event: KeyboardEvent) {
		if (event.code === heldKey) heldKey = '';
		if (event.key !== 'Alt') return;
		altHeld = false;
		if (!altAlone || mac) return;
		altAlone = false;
		// Keeps the browser from moving focus to its own menu.
		event.preventDefault();
		usingKeys = true;
		toggleFocus();
	}

	function onWindowContextMenu(event: MouseEvent) {
		if (event.target instanceof Node && bar?.contains(event.target)) event.preventDefault();
	}

	function onWindowPointerDown(event: PointerEvent) {
		usingKeys = false;
		altAlone = false;
		if (open !== null && !(event.target instanceof Node && bar?.contains(event.target))) leave();
	}
</script>

<svelte:window
	onfocusin={onWindowFocusIn}
	onfocusout={onWindowFocusOut}
	onkeydowncapture={onWindowKeyDownCapture}
	onkeydown={onWindowKeyDown}
	onkeyup={onWindowKeyUp}
	onpointerdown={onWindowPointerDown}
	oncontextmenu={onWindowContextMenu}
	onresize={measure}
	onblur={() => {
		altHeld = false;
		altAlone = false;
		heldKey = '';
	}}
/>

{#snippet text(label: string)}
	{@const { before, key, after } = mnemonic(label)}
	{before}<u>{key}</u>{after}
{/snippet}

<div
	class="menu-bar"
	class:underlined
	role="menubar"
	aria-label="Menu Bar"
	bind:this={bar}
	{onfocusin}
	{onfocusout}
>
	{#each menus as menu, index (menu.label)}
		<div role="none">
			<button
				type="button"
				class="title"
				class:joined={open === index && joined}
				role="menuitem"
				id="menu-title-{index}"
				aria-haspopup="menu"
				aria-expanded={open === index}
				aria-keyshortcuts={mac ? undefined : `Alt+${mnemonic(menu.label).key.toUpperCase()}`}
				tabindex={index === current ? 0 : -1}
				bind:this={titles[index]}
				onpointerdown={(event) => onTitlePointerDown(event, index)}
				onpointerenter={() => {
					if (open !== null && open !== index) openMenu(index, 'menu');
				}}
				onclick={(event) => {
					// A click with no pointer press comes from assistive technology.
					if (event.detail === 0 && open !== index) openMenu(index, 'first');
				}}
				onkeydown={(event) => onTitleKeyDown(event, index)}
			>
				<span>{@render text(menu.label)}</span>
			</button>
			<div
				class="menu"
				class:joined={open === index && joined}
				style:--title-width="{titleWidth}px"
				role="menu"
				aria-labelledby="menu-title-{index}"
				tabindex="-1"
				popover="manual"
				bind:this={popups[index]}
				onpointerdown={(event) => event.preventDefault()}
				onpointerleave={(event) => {
					if (event.currentTarget.contains(document.activeElement)) event.currentTarget.focus();
				}}
				onkeydown={(event) => onMenuKeyDown(event, index)}
				ontoggle={(event) => {
					if (event.newState === 'closed' && open === index) open = null;
				}}
			>
				{#each menu.groups as group, at (at)}
					{#if at > 0}<div class="divider" role="separator"></div>{/if}
					{#each group as item (item.label)}
						{@const checked = item.checked?.()}
						{@const keys = item.command.keys[0]}
						<div
							class="item"
							role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
							aria-checked={checked}
							aria-keyshortcuts={keys && ariaKeys(keys)}
							tabindex="-1"
							onpointermove={(event) => {
								if (document.activeElement !== event.currentTarget) event.currentTarget.focus();
							}}
							onpointerup={(event) => {
								if (event.button !== 0) return;
								leave();
								// A popover opened while the release is handled would close with it, so the command runs after.
								setTimeout(item.command.run);
							}}
							onclick={(event) => {
								if (event.detail === 0) run(item);
							}}
						>
							<svg class="check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
								{#if checked}<path d="M3.5 8.5 6.5 11.5 12.5 4.5" />{/if}
							</svg>
							<span class="label">{@render text(item.label)}</span>
							{#if keys}<span class="keys">{keyLabel(keys)}</span>{/if}
						</div>
					{/each}
				{/each}
			</div>
		</div>
	{/each}
</div>

<style>
	.menu-bar {
		display: flex;
	}

	.title {
		position: relative;
		display: grid;
		place-items: center;
		height: 22px;
		padding: 0 8px;
		font: inherit;
		color: var(--color-text);
		cursor: pointer;
		background: none;
		border: 0;
		border-radius: var(--radius-control);
	}

	.title:not(.joined):is(:hover, [aria-expanded='true']) {
		background: var(--color-hover);
	}

	/* Outlined on three sides, with the right edge curving into the menu's top edge. */
	.title.joined::before,
	.title.joined::after {
		position: absolute;
		pointer-events: none;
		content: '';
		border: 0 solid var(--color-raised-line);
	}

	/* Mask layers only need to be opaque. The left edge runs 2px down, over the menu's open top edge
	   and into its left edge. Pieces overlap by 1px, so no seam shows where a join falls between
	   device pixels. */
	.title.joined::before {
		inset: 0 0 -2px;
		border-width: 1px 1px 0;
		border-radius: var(--radius-control) var(--radius-control) 0 0;
		mask:
			linear-gradient(currentColor 0 0) top / 100% calc(100% - var(--radius-control) - 1px)
				no-repeat,
			linear-gradient(currentColor 0 0) bottom left / calc(100% - 1px)
				calc(var(--radius-control) + 2px) no-repeat;
	}

	.title.joined::after {
		bottom: -1px;
		left: calc(100% - 1px);
		width: calc(var(--radius-control) + 1px);
		height: calc(var(--radius-control) + 1px);
		border-width: 0 0 1px 1px;
		border-bottom-left-radius: calc(var(--radius-control) + 1px);
	}

	/* Trimmed to the capitals, so text sits in the middle of its box whatever the font. */
	.title span,
	.label,
	.keys {
		text-box: trim-both cap alphabetic;
	}

	u {
		text-decoration: none;
	}

	.underlined u {
		text-decoration: underline;
	}

	/* Under its title, from its left edge, or from its right edge near the window's. */
	.menu {
		inset: auto;
		position-area: bottom span-right;
		position-try-fallbacks: flip-inline;
		min-width: 160px;
		max-height: 100%;
		margin: 0;
		padding: var(--size-card-inset) 0;
		color: var(--color-text);
		background: var(--color-surface-glass);
		backdrop-filter: var(--glass-filter);
		border: 1px solid var(--color-raised-line);
		border-radius: var(--radius-card);
	}

	/* Open along the top edge under the title, up to where the title's curve meets it. */
	.menu.joined {
		border-top-left-radius: 0;
		mask:
			linear-gradient(currentColor 0 0) 0 1px / 100% 100% no-repeat,
			linear-gradient(
					to right,
					transparent calc(var(--title-width) + var(--radius-control) - 1px),
					currentColor 0
				)
				top / 100% 1px no-repeat;
	}

	.menu:focus {
		outline: none;
	}

	.item {
		position: relative;
		display: flex;
		align-items: center;
		height: 24px;
		margin: 0 var(--size-card-inset);
		white-space: nowrap;
		cursor: pointer;
		border-radius: var(--radius-control);
	}

	.item:focus {
		background: var(--color-hover);
		outline: none;
	}

	/* Muted text could fade into the highlight over bright content under the glass. */
	.item:focus .keys {
		color: var(--color-text);
	}

	/* Centered in the room left of the label. */
	.check {
		position: absolute;
		left: 5px;
		fill: none;
		stroke: currentColor;
	}

	.label {
		flex: 1 1 auto;
		padding: 0 26px;
	}

	.keys {
		flex: 2 1 auto;
		padding: 0 26px;
		color: var(--color-text-muted);
		text-align: right;
	}

	.divider {
		margin: 5px 0;
		border-top: 1px solid var(--color-separator);
	}
</style>
