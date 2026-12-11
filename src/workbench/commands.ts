export interface Command {
	label: string;
	/** Written like `Ctrl+Shift+P`. */
	keys: string;
	run: () => void;
}

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

const mac = navigator.userAgent.includes('Mac');

/** Keys written with Mod, which is Cmd on macOS and Ctrl elsewhere, for this platform. */
export function platformKeys(keys: string, onMac = mac): string {
	return keys.replace('Mod', onMac ? 'Meta' : 'Ctrl');
}

// The letter a key types, so shortcuts follow remapped keys. A key that types no Latin letter or
// digit, as with Option on macOS or on a non-Latin layout, goes by its place on a US keyboard.
// Named keys such as ArrowDown keep their name.
function keyName({ key, code }: KeyPress): string {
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
	return commands.find((command) => command.keys === keys);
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

/** Keys as people read them: `Ctrl+Alt+B`, or `⌥⌘B` on macOS. */
export function keyLabel(keys: string, onMac = mac): string {
	if (!onMac) return keys;
	const names = keys.split('+');
	const modifiers = macModifiers.filter(([name]) => names.includes(name));
	return modifiers.map(([, symbol]) => symbol).join('') + (names.at(-1) ?? '');
}
