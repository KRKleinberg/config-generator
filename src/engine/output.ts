import type { Syntax } from './syntax.ts';

export interface BannerStart {
	readonly delimiter: string | null;
	readonly at: number;
}

// delimiter is null when the banner closes on its opening line.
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

function commandPart(syntax: Syntax, line: string): string {
	if (syntax.section.test(line)) return '';
	if (!syntax.stripsComments) return line;
	if (syntax.commentLine.test(line)) return '';
	if (syntax.freeform.test(line)) return line;
	return line.replace(syntax.inlineComment, '');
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
