import type { Command } from './commands.ts';

export interface MenuItem {
	/** With `&` before the letter that picks it in an open menu, like `P&anel`. */
	label: string;
	command: Command;
	/** Shows a check mark while it returns true, for commands that turn something on and off. */
	checked?: () => boolean;
}

export interface Menu {
	/** With `&` before the letter that opens it with Alt, like `&View`. */
	label: string;
	/** Items in groups, with a line between groups. */
	groups: readonly (readonly MenuItem[])[];
}

/** A label split around its mnemonic, the letter after `&`: `P&anel` gives `P`, `a`, `nel`. */
export function mnemonic(label: string): { before: string; key: string; after: string } {
	const at = label.indexOf('&');
	if (at < 0) return { before: label, key: '', after: '' };
	return { before: label.slice(0, at), key: label.charAt(at + 1), after: label.slice(at + 2) };
}

/** Where the first label whose mnemonic is `key` sits, ignoring case, or -1. */
export function findMnemonic(labels: readonly string[], key: string): number {
	const wanted = key.toUpperCase();
	return labels.findIndex((label) => {
		const found = mnemonic(label).key;
		return found !== '' && found.toUpperCase() === wanted;
	});
}
