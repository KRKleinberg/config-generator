import { describe, expect, it } from 'vitest';
import {
	ariaKeys,
	commandFor,
	keyLabel,
	keyParts,
	platformKeys,
	shortcut,
	type Command
} from './commands.ts';

const press = (
	key: string,
	code: string,
	modifiers: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}
) => ({
	key,
	code,
	ctrlKey: modifiers.ctrl ?? false,
	metaKey: modifiers.meta ?? false,
	shiftKey: modifiers.shift ?? false,
	altKey: modifiers.alt ?? false
});

describe('platformKeys', () => {
	it('uses Cmd for Mod on macOS and Ctrl elsewhere', () => {
		expect(platformKeys('Mod+B', false)).toBe('Ctrl+B');
		expect(platformKeys('Mod+Alt+B', false)).toBe('Ctrl+Alt+B');
		expect(platformKeys('Mod+B', true)).toBe('Meta+B');
		expect(platformKeys('Mod+Alt+B', true)).toBe('Meta+Alt+B');
	});
});

describe('shortcut', () => {
	it('writes modifiers first, in a fixed order', () => {
		expect(shortcut(press('b', 'KeyB', { ctrl: true }))).toBe('Ctrl+B');
		expect(shortcut(press('b', 'KeyB', { ctrl: true, alt: true }))).toBe('Ctrl+Alt+B');
		expect(shortcut(press('P', 'KeyP', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+P');
		expect(shortcut(press('b', 'KeyB', { meta: true, alt: true }))).toBe('Meta+Alt+B');
	});

	it('follows the letter a key types', () => {
		expect(shortcut(press('b', 'KeyN', { ctrl: true }))).toBe('Ctrl+B');
	});

	it('goes by the place of a key that types no Latin letter or digit', () => {
		expect(shortcut(press('и', 'KeyB', { ctrl: true }))).toBe('Ctrl+B');
		expect(shortcut(press('∫', 'KeyB', { meta: true, alt: true }))).toBe('Meta+Alt+B');
		expect(shortcut(press('Dead', 'KeyE', { meta: true, alt: true }))).toBe('Meta+Alt+E');
		expect(shortcut(press('&', 'Digit1', { ctrl: true }))).toBe('Ctrl+1');
	});

	it('keeps the names of keys that are not characters', () => {
		expect(shortcut(press('Escape', 'Escape'))).toBe('Escape');
		expect(shortcut(press('F1', 'F1'))).toBe('F1');
		expect(shortcut(press('ArrowDown', 'KeyJ', { ctrl: true }))).toBe('Ctrl+ArrowDown');
	});
});

describe('commandFor', () => {
	const run = () => undefined;
	const commands: Command[] = [
		{ category: 'View', label: 'Toggle Panel', keys: ['Ctrl+J'], run },
		{ category: 'View', label: 'Toggle Secondary Side Bar', keys: ['Ctrl+Alt+B'], run },
		{ category: 'View', label: 'Show All Commands', keys: ['Ctrl+Shift+P', 'F1'], run }
	];

	it('finds the command for the keys pressed', () => {
		expect(commandFor(commands, press('j', 'KeyJ', { ctrl: true }))?.label).toBe('Toggle Panel');
		expect(commandFor(commands, press('b', 'KeyB', { ctrl: true, alt: true }))?.label).toBe(
			'Toggle Secondary Side Bar'
		);
	});

	it('finds a command by any of its keys', () => {
		expect(commandFor(commands, press('P', 'KeyP', { ctrl: true, shift: true }))?.label).toBe(
			'Show All Commands'
		);
		expect(commandFor(commands, press('F1', 'F1'))?.label).toBe('Show All Commands');
	});

	it('finds nothing for keys no command has', () => {
		expect(commandFor(commands, press('j', 'KeyJ'))).toBeUndefined();
		expect(commandFor(commands, press('J', 'KeyJ', { ctrl: true, shift: true }))).toBeUndefined();
		expect(commandFor(commands, press('j', 'KeyJ', { meta: true }))).toBeUndefined();
	});
});

describe('ariaKeys', () => {
	it('spells Ctrl out as Control', () => {
		expect(ariaKeys('Ctrl+Alt+B')).toBe('Control+Alt+B');
		expect(ariaKeys('Meta+Alt+B')).toBe('Meta+Alt+B');
	});
});

describe('keyLabel', () => {
	it('writes keys with plus signs, or as symbols on macOS', () => {
		expect(keyLabel('Ctrl+Alt+B', false)).toBe('Ctrl+Alt+B');
		expect(keyLabel('Meta+B', true)).toBe('⌘B');
		expect(keyLabel('Meta+Alt+B', true)).toBe('⌥⌘B');
		expect(keyLabel('Meta+Shift+P', true)).toBe('⇧⌘P');
	});
});

describe('keyParts', () => {
	it('splits keys into what each key cap shows', () => {
		expect(keyParts('Ctrl+Shift+P', false)).toEqual(['Ctrl', 'Shift', 'P']);
		expect(keyParts('F1', false)).toEqual(['F1']);
		expect(keyParts('Meta+Shift+P', true)).toEqual(['⇧', '⌘', 'P']);
		expect(keyParts('F1', true)).toEqual(['F1']);
	});
});
