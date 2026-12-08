import type { Dialect } from './dialect.ts';
import { stripComments } from './template.ts';

export type Leader = Dialect['comment'];

export interface OutputSettings {
	readonly stripComments: boolean;
	readonly stripIndent: boolean;
	readonly freeformCommands: readonly string[];
}

export const defaultOutputSettings: OutputSettings = {
	stripComments: true,
	stripIndent: true,
	freeformCommands: []
};

export interface Syntax {
	readonly dialect: Dialect;
	readonly comment: Leader;
	readonly stripsComments: boolean;
	readonly stripsIndent: boolean;
	readonly freeform: RegExp;
	readonly section: RegExp;
	readonly commentLine: RegExp;
	readonly bareComment: RegExp;
	readonly inlineComment: RegExp;
}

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
		freeform:
			commands.length > 0
				? new RegExp(`${dialect.freeform.source}|^\\s*(?:${commands.join('|')})\\b`, 'i')
				: dialect.freeform,
		// A name can't start with the leader, so a divider row stays a comment.
		section: new RegExp(`^(${c}{3,})\\s*([^${c}\\s].*)$`),
		commentLine: new RegExp(`^\\s*${c}`),
		bareComment: new RegExp(`^\\s*${c}\\s*$`),
		inlineComment: new RegExp(`\\s+${c}.*$`)
	};
}

// Named markers vote for ! or #, then badges break a tie; ! by default.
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
