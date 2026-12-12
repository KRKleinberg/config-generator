import {
	EXPRESSION_RE,
	evaluateExpression,
	expressionVariables,
	type Values
} from './expression.ts';
import { cleanFormatting, cleanOutputLines, revealBanners, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';
import { resolveConditionals, stripComments } from './template.ts';
import { everyMatch } from './text.ts';
import { restoreTokens, token, TOKEN_MARK } from './tokens.ts';
import { pasteWarnings, type PasteWarning } from './warnings.ts';

export interface Rendered {
	readonly config: string;
	readonly warnings: readonly PasteWarning[];
}

export function renderConfig(template: string, values: Values, syntax: Syntax): Rendered {
	const rendered: string[] = [];
	const add = (value: string): string => {
		rendered.push(value);
		return token(rendered.length - 1);
	};
	const unfilled = new Set<string>();
	// Tokens of expressions that name no variable, so they stay in the config as written.
	const unrendered = new Set<string>();
	let text = resolveConditionals(stripComments(template), values);
	// A token mark already in the template becomes a value of its own, so it never pairs with a token.
	text = text.replaceAll(TOKEN_MARK, add);
	const restore = (tokenized: string): string => restoreTokens(tokenized, rendered);
	// Values pass the badge and comment strips as tokens, so their text is never read as markup. Only
	// the parts a device reads as banner syntax are written out first.
	text = text.replace(everyMatch(EXPRESSION_RE), (match: string, content: string) => {
		const expression = restore(content);
		const { text: value, filled } = evaluateExpression(expression, values);
		const placeholder = add(filled ? value : restore(match));
		if (!filled) unfilled.add(placeholder);
		if (!filled && expressionVariables(expression).length === 0) unrendered.add(placeholder);
		return placeholder;
	});
	text = revealBanners(
		syntax,
		text,
		(placeholder) => (unfilled.has(placeholder) ? null : restore(placeholder)),
		add
	);
	if (syntax.stripsBadges) text = stripBadges(syntax, text);
	return {
		config: cleanFormatting(syntax, restore(cleanOutputLines(syntax, text))),
		warnings: pasteWarnings(syntax, cleanFormatting(syntax, text), restore, unrendered)
	};
}
