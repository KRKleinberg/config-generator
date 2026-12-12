import { bannerCloses, bannerStart, commandPart } from './output.ts';
import type { Syntax } from './syntax.ts';
import { everyMatch } from './text.ts';
import { TOKEN_RE } from './tokens.ts';

export interface PasteWarning {
	/** 0-based row in the rendered text before output cleaning, comments and section headers included. */
	readonly line: number;
	readonly message: string;
}

// Ctrl-V (0x16) escapes ? and tab; encoding hazards have no escape.
// eslint-disable-next-line no-control-regex -- matches the Ctrl-V byte on purpose
const RISK_CHAR_RE = /(?<!\u{16})[\t?]|[\u{80}-\u{10FFFF}]/gu;
// A whole tag, or a stray opener or closer.
const SYNTAX_RE = /\{[{%#](?:[^{}%#]*[}%#]\})?|[}%#]\}/g;

function riskCharName(char: string): string {
	if (char === '\t') return 'Tab (terminal completion, unless escaped with Ctrl-V)';
	if (char === '?') return '`?` (CLI help character, unless escaped with Ctrl-V)';
	if (char === '\u{A0}') return 'Non-breaking space';
	return `Non-ASCII character \`${char}\``;
}

/**
 * text still holds values as tokens; restore puts them back to check what is sent. unrendered holds
 * the tokens of expressions that name no variable, which are sent as written.
 */
export function pasteWarnings(
	syntax: Syntax,
	text: string,
	restore: (tokenized: string) => string,
	unrendered: ReadonlySet<string>
): PasteWarning[] {
	const warnings: PasteWarning[] = [];
	const add = (line: number, message: string): void => {
		warnings.push({ line, message });
	};
	const fixedDelimiter = syntax.dialect.banner?.delimiter ?? null;
	let open: string | null = null;
	let openedOn = -1;
	for (const [i, line] of text.split('\n').entries()) {
		const continued = open !== null;
		let banner = open;
		let command = line;
		let from = 0;
		if (open !== null) {
			if (bannerCloses(syntax, line, open)) {
				open = null;
				// A closing line of its own is sent bare.
				if (fixedDelimiter !== null) command = fixedDelimiter;
			}
		} else {
			const start = bannerStart(syntax, line);
			if (start) {
				banner = start.delimiter ?? line.charAt(start.at);
				from = start.at + 1;
				if (start.delimiter !== null) {
					open = start.delimiter;
					openedOn = i;
				}
			}
			// Only banner text after a delimiter is sent as written.
			if (start === null || fixedDelimiter !== null) command = commandPart(syntax, line);
		}
		// Trailing whitespace is trimmed from the config, so it is never sent.
		const sent = restore(command).trimEnd();
		// Stripped indentation is never sent; banner text keeps its own.
		const indent =
			!continued && syntax.stripsIndent ? command.length - command.trimStart().length : 0;
		const named = new Set<string>();
		for (const match of sent.matchAll(RISK_CHAR_RE)) {
			if (match.index >= indent) named.add(riskCharName(match[0]));
		}
		for (const name of named) add(i, `Contains ${name}`);
		// Values are still tokens here, so only the template's own syntax counts, along with the
		// expressions sent as written.
		const unrenderedCount =
			(command.match(SYNTAX_RE)?.length ?? 0) +
			(command.match(everyMatch(TOKEN_RE)) ?? []).filter((placeholder) =>
				unrendered.has(placeholder)
			).length;
		for (let n = 0; n < unrenderedCount; n++) {
			add(i, 'Unrendered template syntax; the device will reject it');
		}

		if (banner !== null) {
			const rest = command.slice(from);
			// A value holding the delimiter ends the banner early on the device.
			const early =
				fixedDelimiter === null
					? (rest.match(everyMatch(TOKEN_RE)) ?? []).some((token) =>
							restore(token).includes(banner)
						)
					: sent.trim() === fixedDelimiter && command.trim() !== fixedDelimiter;
			if (early) {
				add(
					i,
					`Value contains the banner delimiter \`${banner}\`; the device ends the banner there`
				);
			}
			continue;
		}
		// The first group that takes part in the match holds the text.
		const description = syntax.dialect.description.exec(sent)?.slice(1).find(Boolean);
		const max = syntax.dialect.descriptionMax;
		if (description !== undefined && description.length > max) {
			add(i, `Description exceeds ${String(max)} characters`);
		}
	}
	if (open !== null) {
		add(openedOn, `Banner delimiter \`${open}\` never closes; every line after it is banner text`);
	}
	return warnings;
}
