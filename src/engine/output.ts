import type { Syntax } from './syntax.ts';
import { TOKEN_RE } from './tokens.ts';

export interface BannerStart {
	readonly delimiter: string | null;
	/** Index of the command's last character: the delimiter, unless the banner ends with a closing line. */
	readonly at: number;
}

/** delimiter is null when the banner closes on its opening line. */
export function bannerStart({ dialect }: Syntax, line: string): BannerStart | null {
	const grammar = dialect.banner;
	const match = grammar?.start.exec(line);
	if (!grammar || !match) return null;
	const [opening, captured = ''] = match;
	const at = opening.length - 1;
	if (grammar.delimiter !== null) return { delimiter: grammar.delimiter, at };
	return { delimiter: line.slice(opening.length).includes(captured) ? null : captured, at };
}

export function bannerCloses({ dialect }: Syntax, line: string, delimiter: string): boolean {
	return dialect.banner?.delimiter ? line.trim() === delimiter : line.includes(delimiter);
}

function dedent({ stripsIndent }: Syntax, line: string): string {
	return stripsIndent ? line.trimStart() : line;
}

// A value that is a word of its own counts as a number, as in access-list {{ N }} remark.
const WORD_VALUE_RE = new RegExp(`(?<!\\S)${TOKEN_RE.source}(?!\\S)`, 'gu');

export function commandPart(syntax: Syntax, line: string): string {
	if (syntax.section.test(line)) return '';
	if (!syntax.stripsComments) return line;
	if (syntax.commentLine.test(line)) return '';
	if (syntax.freeform.test(line.replace(WORD_VALUE_RE, '0'))) return line;
	return line.replace(syntax.inlineComment, (match) => (match.startsWith('"') ? match : ''));
}

export function cleanOutputLines(syntax: Syntax, text: string): string {
	const out: string[] = [];
	let delimiter: string | null = null;
	for (const line of text.split('\n')) {
		if (delimiter !== null) {
			out.push(line);
			if (bannerCloses(syntax, line, delimiter)) delimiter = null;
			continue;
		}
		const banner = bannerStart(syntax, line);
		if (banner) {
			out.push(dedent(syntax, line));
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

export function cleanFormatting({ dialect }: Syntax, text: string): string {
	const lines = text
		.split('\n')
		.map((line) => line.trimEnd())
		.join('\n');
	// Generic keeps the first line's indentation; only blank edges go.
	return dialect.generic ? lines.replace(/^\n+/, '').replace(/\n+$/, '') : lines.trim();
}

/** Banner text keeps its badges; a banner's opening and closing lines lose theirs. */
export function stripBadges(syntax: Syntax, text: string): string {
	const fixedDelimiter = syntax.dialect.banner?.delimiter ?? null;
	// A badge that starts inside a quoted string ends at the closing quote.
	const cut = (line: string, from = 0, to = line.length): string => {
		let seen = 0;
		let quotes = 0;
		return line.slice(from, to).replace(syntax.badge, (match: string, offset: number) => {
			for (const end = from + offset; seen < end; seen++) if (line[seen] === '"') quotes++;
			const quote = match.indexOf('"');
			if (quote === -1 || quotes % 2 === 0) return '';
			return match.slice(0, quote).endsWith(':') ? match : match.slice(quote);
		});
	};
	// An opening line splits at its closing delimiter, so no badge swallows it.
	const command = (line: string): string => {
		const banner = fixedDelimiter === null ? bannerStart(syntax, line) : null;
		const close = banner ? line.indexOf(line.charAt(banner.at), banner.at + 1) : -1;
		return close === -1 ? cut(line) : cut(line, 0, close) + cut(line, close);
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
							: cut(line).trim() === delimiter
								? 0
								: -1;
					if (at === -1) return line;
					delimiter = null;
					return line.slice(0, at) + cut(line, at);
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
