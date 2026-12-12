import type { Dialect } from './dialect.ts';
import { stripComments } from './template.ts';
import { TOKEN_MARK } from './tokens.ts';

export type Leader = Dialect['comment'];

export interface OutputSettings {
	readonly stripComments: boolean;
	readonly stripIndent: boolean;
	readonly stripBadges: boolean;
	readonly freeformCommands: readonly string[];
}

export const defaultOutputSettings: OutputSettings = {
	stripComments: true,
	stripIndent: true,
	stripBadges: true,
	freeformCommands: []
};

export interface Syntax {
	readonly dialect: Dialect;
	readonly comment: Leader;
	readonly stripsComments: boolean;
	readonly stripsIndent: boolean;
	readonly stripsBadges: boolean;
	readonly freeform: RegExp;
	readonly section: RegExp;
	readonly commentLine: RegExp;
	readonly bareComment: RegExp;
	readonly inlineComment: RegExp;
	readonly badge: RegExp;
}

// A double-quoted string opens and closes only at the edge of a word or value, so an inch mark (19")
// opens none. A backslash escapes a quote, as on Junos.
const EDGE = String.raw`\w${TOKEN_MARK}`;
export const QUOTED_RE = new RegExp(String.raw`(?<![${EDGE}\\])"(?:[^"\\\n]|\\.)*"(?![${EDGE}])`);

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileSyntax(
	dialect: Dialect,
	settings: OutputSettings,
	leader: Leader = dialect.comment
): Syntax {
	const c = dialect.generic ? leader : dialect.comment;
	const commands = settings.freeformCommands.map(escapeRegExp);
	return {
		dialect,
		comment: c,
		// Generic sends lines as written, indentation included.
		stripsComments: settings.stripComments && !dialect.generic,
		stripsIndent: settings.stripIndent && !dialect.generic,
		stripsBadges: settings.stripBadges,
		freeform:
			commands.length > 0
				? new RegExp(`${dialect.freeform.source}|^\\s*(?:${commands.join('|')})\\b`, 'i')
				: dialect.freeform,
		// A name can't start with the leader, so a divider row stays a comment.
		section: new RegExp(`^(${c}{3,})\\s*([^${c}\\s].*)$`),
		commentLine: new RegExp(`^\\s*${c}`),
		bareComment: new RegExp(`^\\s*${c}\\s*$`),
		// A quoted string matches first, so a leader inside one is never a comment. A comment starts
		// only at the first of its spaces, so a long run of spaces is read once.
		inlineComment: new RegExp(`${QUOTED_RE.source}|(?<!\\s)\\s+${c}.*$`, 'g'),
		// After whitespace or at line start, so P@ss!NOTE:1 is a value; ends at a leader after whitespace.
		badge: new RegExp(
			`(?<![^\\s])${c}[A-Z][A-Z0-9_-]*:[^\\S\\n]*(?!${c})(?:[^\\n${c}]|(?<!\\s)${c})+`,
			'g'
		)
	};
}

/** Named markers vote for ! or #, then badges break a tie; ! by default. */
export function markerLeader(template: string): Leader {
	const body = stripComments(template);
	const count = (pattern: RegExp): number => body.match(pattern)?.length ?? 0;
	const vote = (bang: number, hash: number): Leader | null =>
		hash > bang ? '#' : bang > hash ? '!' : null;
	return (
		vote(count(/^!{3,}[^\S\n]*[^!\s]/gm), count(/^#{3,}[^\S\n]*[^#\s]/gm)) ??
		vote(count(/(?<![^\s])![A-Z][A-Z0-9_-]*:/g), count(/(?<![^\s])#[A-Z][A-Z0-9_-]*:/g)) ??
		'!'
	);
}
