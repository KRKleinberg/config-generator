import { QUOTED_RE, type Syntax } from './syntax.ts';
import { TOKEN_RE } from './tokens.ts';

export interface BannerStart {
	readonly delimiter: string | null;
	/** Index of the command's last character: the delimiter, unless the banner ends with a closing line. */
	readonly at: number;
}

/** delimiter is null when the banner closes on its opening line. */
export function bannerStart(syntax: Syntax, line: string): BannerStart | null {
	const grammar = syntax.dialect.banner;
	if (!grammar) return null;
	// A banner that ends on a line of its own opens with a command, read as it is sent.
	const match = grammar.start.exec(grammar.delimiter === null ? line : commandPart(syntax, line));
	if (!match) return null;
	const [opening, captured = ''] = match;
	const at = opening.length - 1;
	if (grammar.delimiter !== null) return { delimiter: grammar.delimiter, at };
	return { delimiter: line.slice(opening.length).includes(captured) ? null : captured, at };
}

export function bannerCloses(syntax: Syntax, line: string, delimiter: string): boolean {
	// A closing line of its own is read as it is sent, like the command that opens the banner.
	return syntax.dialect.banner?.delimiter
		? commandPart(syntax, line).trim() === delimiter
		: line.includes(delimiter);
}

function dedent({ stripsIndent }: Syntax, line: string): string {
	return stripsIndent ? line.trimStart() : line;
}

// A value that is a word of its own counts as a number, as in access-list {{ N }} remark.
const WORD_VALUE_RE = new RegExp(`(?<!\\S)${TOKEN_RE.source}(?!\\S)`, 'gu');

// A word inside a badge never makes a line sent as written.
function dropsInlineComment(syntax: Syntax, line: string, withoutBadges = line): boolean {
	return (
		syntax.stripsComments &&
		!syntax.section.test(line) &&
		!syntax.commentLine.test(line) &&
		!syntax.freeform.test(withoutBadges.replace(WORD_VALUE_RE, '0'))
	);
}

export function commandPart(syntax: Syntax, line: string): string {
	if (syntax.section.test(line)) return '';
	if (syntax.stripsComments && syntax.commentLine.test(line)) return '';
	if (!dropsInlineComment(syntax, line)) return line;
	return line.replace(syntax.inlineComment, (match) => (match.startsWith('"') ? match : ''));
}

export function cleanOutputLines(syntax: Syntax, text: string): string {
	const fixedDelimiter = syntax.dialect.banner?.delimiter ?? null;
	const out: string[] = [];
	let delimiter: string | null = null;
	for (const line of text.split('\n')) {
		if (delimiter !== null) {
			const closes = bannerCloses(syntax, line, delimiter);
			// A closing line of its own is sent bare, so the device ends the banner there too.
			out.push(closes && fixedDelimiter !== null ? fixedDelimiter : line);
			if (closes) delimiter = null;
			continue;
		}
		const banner = bannerStart(syntax, line);
		if (banner) {
			out.push(dedent(syntax, fixedDelimiter === null ? line : commandPart(syntax, line)));
			delimiter = banner.delimiter;
			continue;
		}
		// A bare leader answers a device prompt on paste, so it is always sent.
		if (!syntax.dialect.generic && syntax.bareComment.test(line)) {
			out.push(syntax.comment);
			continue;
		}
		if (syntax.section.test(line)) continue;
		if (syntax.stripsComments && syntax.commentLine.test(line)) continue;
		out.push(dedent(syntax, commandPart(syntax, line)));
	}
	return out.join('\n');
}

export function cleanFormatting({ stripsIndent }: Syntax, text: string): string {
	const lines = text
		.split('\n')
		.map((line) => line.trimEnd())
		.join('\n');
	// Sent with its indentation, the first line keeps it too; only blank edges go.
	return stripsIndent ? lines.trim() : lines.replace(/^\n+/, '').replace(/\n+$/, '');
}

/** Banner text keeps its badges; a banner's opening and closing lines lose theirs. */
export function stripBadges(syntax: Syntax, text: string): string {
	const fixedDelimiter = syntax.dialect.banner?.delimiter ?? null;
	// Strings are found on the line as written, so removing a badge never changes how quotes pair.
	const cut = (line: string, from = 0, to = line.length, commandLine = false): string => {
		const strings = [...line.matchAll(new RegExp(QUOTED_RE, 'g'))].map(({ 0: quoted, index }) => ({
			start: index,
			end: index + quoted.length
		}));
		const within = (at: number) => strings.find(({ start, end }) => start < at && at < end);
		let kept = '';
		let next = from;
		let comment = -1;
		for (const { 0: badge, index } of line.slice(from, to).matchAll(syntax.badge)) {
			const start = from + index;
			let end = start + badge.length;
			const string = within(start);
			if (string) {
				// A badge that starts inside a quoted string ends at the closing quote.
				const quote = string.end - 1;
				if (quote < end) {
					if (line.slice(start, quote).endsWith(':')) continue;
					end = quote;
				}
			} else if (commandLine && comment === -1) {
				comment = kept.length + start - next;
			}
			kept += line.slice(next, start);
			next = end;
		}
		kept += line.slice(next, to);
		// A comment line keeps its leader once its badges are gone, so it stays a comment.
		const leader = commandLine ? syntax.commentLine.exec(line) : null;
		if (leader && kept.trim() !== '' && !syntax.commentLine.test(kept)) {
			return leader[0] + kept.trimStart();
		}
		// The first badge outside a string starts the line's comment, which goes with it.
		return comment !== -1 && dropsInlineComment(syntax, line, kept) ? kept.slice(0, comment) : kept;
	};
	// A badge that starts on a closing delimiter leaves it, so the banner still closes.
	const delimited = (line: string, at: number): string => {
		const rest = cut(line, at);
		return rest.startsWith(line.charAt(at)) ? rest : line.charAt(at) + rest;
	};
	// An opening line splits at its closing delimiter, so no badge swallows it. The close keeps its
	// delimiter only while the line still opens the banner, or it would open one over the next lines.
	const command = (line: string): string => {
		const banner = bannerStart(syntax, line);
		const close =
			banner && fixedDelimiter === null ? line.indexOf(line.charAt(banner.at), banner.at + 1) : -1;
		if (close === -1) return cut(line, 0, line.length, banner === null);
		const head = cut(line, 0, close);
		const opens = bannerStart(syntax, head + line.charAt(close))?.delimiter === null;
		return head + (opens ? delimited(line, close) : cut(line, close));
	};
	let delimiter: string | null = null;
	const lines = text.split('\n');
	return (
		lines
			.map((line) => {
				if (delimiter !== null) {
					const at =
						fixedDelimiter === null
							? line.indexOf(delimiter)
							: commandPart(syntax, cut(line)).trim() === delimiter
								? 0
								: -1;
					if (at === -1) return line;
					delimiter = null;
					return (
						line.slice(0, at) + (fixedDelimiter === null ? delimited(line, at) : cut(line, at))
					);
				}
				const stripped = command(line);
				delimiter = bannerStart(syntax, stripped)?.delimiter ?? null;
				return stripped;
			})
			// A line that held only badges goes rather than leave a blank line.
			.filter((line, i) => line.trim() !== '' || lines[i]?.trim() === '')
			.join('\n')
	);
}
