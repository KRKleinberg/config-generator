import {
	evaluateExpression,
	expressionVariables,
	simplifyExpression,
	type Values
} from './expression.ts';
import { cleanFormatting, cleanOutputLines, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';
import { resolveConditionals, stripComments } from './template.ts';

const EXPRESSION_RE = /\{\{(.+?)\}\}/g;
// Private use: never in a config, and neither whitespace nor a word character.
const MARK = '\u{E000}';
const TOKEN_RE = /\u{E000}(\d+)\u{E000}/gu;

export function renderConfig(template: string, values: Values, syntax: Syntax): string {
	const rendered: string[] = [];
	let text = resolveConditionals(stripComments(template), values);
	// Values pass the badge and comment strips as tokens, so their text is never read as markup.
	text = text.replace(EXPRESSION_RE, (match: string, content: string) => {
		const { text: value, filled } = evaluateExpression(content, values);
		if (!filled && expressionVariables(content).length === 0) return match;
		rendered.push(filled ? value : simplifyExpression(content));
		return MARK + String(rendered.length - 1) + MARK;
	});
	if (syntax.stripsBadges) text = stripBadges(syntax, text);
	const restored = cleanOutputLines(syntax, text).replace(
		TOKEN_RE,
		(_token: string, index: string) => rendered[Number(index)] ?? ''
	);
	return cleanFormatting(syntax, restored);
}
