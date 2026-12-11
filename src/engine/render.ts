import { EXPRESSION_RE, evaluateExpression, type Values } from './expression.ts';
import { cleanFormatting, cleanOutputLines, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';
import { resolveConditionals, stripComments } from './template.ts';
import { restoreTokens, token } from './tokens.ts';
import { pasteWarnings, type PasteWarning } from './warnings.ts';

export interface Rendered {
	readonly config: string;
	readonly warnings: readonly PasteWarning[];
}

export function renderConfig(template: string, values: Values, syntax: Syntax): Rendered {
	const rendered: string[] = [];
	let text = resolveConditionals(stripComments(template), values);
	// Values pass the badge and comment strips as tokens, so their text is never read as markup.
	text = text.replace(EXPRESSION_RE, (match: string, content: string) => {
		const { text: value, filled } = evaluateExpression(content, values);
		rendered.push(filled ? value : match);
		return token(rendered.length - 1);
	});
	if (syntax.stripsBadges) text = stripBadges(syntax, text);
	const restore = (tokenized: string): string => restoreTokens(tokenized, rendered);
	return {
		config: cleanFormatting(syntax, restore(cleanOutputLines(syntax, text))),
		warnings: pasteWarnings(syntax, cleanFormatting(syntax, text), restore)
	};
}
