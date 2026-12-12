import {
	EXPRESSION_RE,
	expressionVariables,
	VAR_NAME,
	VAR_NAME_RE,
	type Values
} from './expression.ts';
import { everyMatch } from './text.ts';

// One pass, so a comment ends at its first #} as in Jinja. A line of comments alone goes with its
// newline, so it leaves no blank line.
const COMMENT_RE = /^[ \t]*(?:\{#(?:(?!#\})[\s\S])*#\}[ \t]*)+(?:\n|$)|\{#[\s\S]*?#\}/gm;
// Each tag can match only one way, or a long line of tags backtracks exponentially.
const TAG_LINE_RE = /^[ \t]*((?:\{%\s*(?:if\s[^%\n]*(?:\n\s*)?|else\s*|endif\s*)%\}[ \t]*)+)$/gm;
// Innermost blocks only: a branch holds no other if, else or endif, so nested blocks resolve inside
// out.
const IF_ELSE_RE = new RegExp(
	String.raw`\{%\s*if\s+(not\s+)?(${VAR_NAME})\s*%\}(((?!\{%\s*(?:if|else|endif))[\s\S])*?)\{%\s*else\s*%\}(((?!\{%\s*(?:if|else|endif))[\s\S])*?)\{%\s*endif\s*%\}(\n?)`,
	'g'
);
const IF_RE = new RegExp(
	String.raw`\{%\s*if\s+(not\s+)?(${VAR_NAME})\s*%\}(((?!\{%\s*(?:if|else|endif))[\s\S])*?)\{%\s*endif\s*%\}(\n?)`,
	'g'
);
const CONDITION_USE_RE = new RegExp(String.raw`\{%\s*if\s+(?:not\s+)?(${VAR_NAME})\s*%\}`, 'g');
// A tag the resolver reads; any other tag stays as text.
const READ_TAG_RE = new RegExp(
	String.raw`\{%\s*(?:if\s+(?:not\s+)?${VAR_NAME}\s*|else\s*|endif\s*)%\}`,
	'g'
);

export function stripComments(template: string): string {
	return template.replace(COMMENT_RE, '');
}

export function templateVariables(template: string): string[] {
	const text = stripComments(template);
	// Separate scans, so a broken expression can't swallow a condition; names keep the order they
	// are first used in.
	const uses = [
		...[...text.matchAll(everyMatch(EXPRESSION_RE))].map((match) => ({
			at: match.index,
			names: expressionVariables(match[1] ?? '')
		})),
		...[...text.matchAll(CONDITION_USE_RE)].map((match) => ({
			at: match.index,
			names: [match[1] ?? '']
		}))
	].sort((a, b) => a.at - b.at);
	const names = new Set<string>();
	for (const use of uses) for (const name of use.names) if (VAR_NAME_RE.test(name)) names.add(name);
	return [...names];
}

// "\n" is tags on lines of their own; "\n\n" holds one typed blank line.
function branchLines(branch: string): string[] {
	if (branch === '' || branch === '\n') return [];
	return branch.replace(/^\n/, '').replace(/\n$/, '').split('\n');
}

function atLineStart(offset: number, text: string): boolean {
	return offset === 0 || text[offset - 1] === '\n';
}

export function resolveConditionals(template: string, values: Values): string {
	const holds = (negated: string | undefined, name: string): boolean => {
		const present = (values.get(name) ?? '').trim() !== '';
		return negated === undefined ? present : !present;
	};
	// A character the template doesn't hold marks the lines of blocks that all come out blank.
	let code = 0xe001;
	while (template.includes(String.fromCodePoint(code))) code++;
	const blank = String.fromCodePoint(code);
	// A line whose one-line blocks all come out blank, leaving nothing but spaces, tabs and tags of
	// longer blocks, keeps just those tags, between two marks. Until every block is resolved, the
	// marks hold the line's place, so the tags around it never join the lines on either side.
	const resolveLine = (line: string): string => {
		if (!line.includes('{%')) return line;
		let text = line;
		let previous: string;
		do {
			previous = text;
			text = text
				.replace(
					IF_ELSE_RE,
					(
						_block: string,
						negated: string | undefined,
						name: string,
						yes: string,
						_yesEnd: string,
						no: string
					) => (holds(negated, name) ? yes : no)
				)
				.replace(
					IF_RE,
					(_block: string, negated: string | undefined, name: string, content: string) =>
						holds(negated, name) ? content : ''
				);
		} while (text !== previous);
		if (text === line || !/^[ \t]*$/.test(text.replace(READ_TAG_RE, ''))) return line;
		return blank + (text.match(READ_TAG_RE)?.join('') ?? '') + blank;
	};
	// A line of tags alone is layout, so its indentation goes with it.
	let result = template
		.split('\n')
		.map(resolveLine)
		.join('\n')
		.replace(TAG_LINE_RE, (_line: string, tags: string) =>
			tags.trimEnd().replace(/%\}[ \t]+\{%/g, '%}{%')
		);
	let previous: string;
	do {
		previous = result;
		result = result.replace(
			IF_ELSE_RE,
			(
				_match: string,
				negated: string | undefined,
				name: string,
				yes: string,
				_yesEnd: string,
				no: string,
				_noEnd: string,
				tail: string,
				offset: number,
				text: string
			) => {
				const body = branchLines(holds(negated, name) ? yes : no);
				// An empty branch on lines of its own leaves no blank line.
				return body.length === 0 && atLineStart(offset, text) ? '' : body.join('\n') + tail;
			}
		);
		result = result.replace(
			IF_RE,
			(
				_match: string,
				negated: string | undefined,
				name: string,
				content: string,
				_contentEnd: string,
				tail: string,
				offset: number,
				text: string
			) => {
				const body = branchLines(content);
				if (body.length > 0 && holds(negated, name)) return body.join('\n') + tail;
				// Inline, the newline after the block stays, or two lines merge.
				return atLineStart(offset, text) ? '' : tail;
			}
		);
	} while (result !== previous);
	// A line left with nothing but marks, spaces and tabs goes with its newline; the last line has
	// none, so the newline before it stays.
	const rows = result.split('\n');
	const marked = (row: string): boolean =>
		row.includes(blank) && /^[ \t]*$/.test(row.replaceAll(blank, ''));
	return rows
		.flatMap((row, i) => {
			if (!marked(row)) return [row.replaceAll(blank, '')];
			return i === rows.length - 1 ? [''] : [];
		})
		.join('\n');
}
