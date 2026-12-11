export interface Command {
	/** Shown before the label in the Command Palette, like `View`. */
	category: string;
	label: string;
	/** Each written like `Ctrl+Shift+P`. The first is the one shown. */
	keys: readonly string[];
	run: () => void;
}

/** A mode of the Command Palette, chosen by what the text starts with, like `>` for commands. */
export interface Mode {
	prefix: string;
	label: string;
	/** The keys that open the palette in this mode. */
	keys: readonly string[];
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Whether this browser runs on macOS. */
export const mac = navigator.userAgent.includes('Mac');

/** Keys written with Mod, which is Cmd on macOS and Ctrl elsewhere, for this platform. */
export function platformKeys(keys: string, onMac = mac): string {
	return keys.replace('Mod', onMac ? 'Meta' : 'Ctrl');
}

/**
 * The letter a key types, so shortcuts follow remapped keys. A key that types no Latin letter or
 * digit, as with Option on macOS or on a non-Latin layout, goes by its place on a US keyboard. Named
 * keys such as ArrowDown keep their name.
 */
export function keyName({ key, code }: KeyPress): string {
	if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
	const place = /^(?:Key|Digit)(.)$/.exec(code)?.[1];
	const named = key !== 'Dead' && /^[A-Z][a-zA-Z0-9]+$/.test(key);
	if (place && !named) return place;
	return key.length === 1 ? key.toUpperCase() : key;
}

/** The keys of a key press, written like `Ctrl+Shift+P`. */
export function shortcut(press: KeyPress): string {
	const modifiers = [
		press.ctrlKey && 'Ctrl',
		press.metaKey && 'Meta',
		press.shiftKey && 'Shift',
		press.altKey && 'Alt'
	];
	return [...modifiers, keyName(press)].filter(Boolean).join('+');
}

/** The command a key press runs, if any. */
export function commandFor(commands: readonly Command[], press: KeyPress): Command | undefined {
	const keys = shortcut(press);
	return commands.find((command) => command.keys.includes(keys));
}

/** Keys as `aria-keyshortcuts` names them. */
export function ariaKeys(keys: string): string {
	return keys.replace('Ctrl', 'Control');
}

// macOS writes modifiers as symbols, in this order, right before the key.
const macModifiers = [
	['Ctrl', '⌃'],
	['Alt', '⌥'],
	['Shift', '⇧'],
	['Meta', '⌘']
] as const;

/** The keys one by one, as people read them: `Ctrl`, `Alt`, `B`, or `⌥`, `⌘`, `B` on macOS. */
export function keyParts(keys: string, onMac = mac): string[] {
	const names = keys.split('+');
	if (!onMac) return names;
	const modifiers = macModifiers.filter(([name]) => names.includes(name));
	return [...modifiers.map(([, symbol]) => symbol), names.at(-1) ?? ''];
}

/** What goes between keys as people read them: `+`, or nothing on macOS. */
export function keySeparator(onMac = mac): string {
	return onMac ? '' : '+';
}

/** Keys as people read them: `Ctrl+Alt+B`, or `⌥⌘B` on macOS. */
export function keyLabel(keys: string, onMac = mac): string {
	return keyParts(keys, onMac).join(keySeparator(onMac));
}
