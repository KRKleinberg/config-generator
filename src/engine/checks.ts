import {
	ARGUMENTS_RE,
	EXPRESSION_RE,
	isValidExpression,
	parseExpression,
	unsupportedFilters,
	VAR_NAME
} from './expression.ts';
import { stripComments } from './template.ts';
import { everyMatch } from './text.ts';

const UNSUPPORTED_TAG_RE = /\{%\s*(?!if\b|else\b|endif\b)([\w-]+)\b/g;
const IF_TAG_RE = /\{%\s*if\b([\s\S]*?)%\}/g;
// Only VAR or not VAR evaluates, with VAR a variable name.
const CONDITION_RE = new RegExp(String.raw`^\s+(?:not\s+)?${VAR_NAME}\s*$`);
// A {% that never closes stops at the next {%, so it can't swallow the tags after it.
const TAG_RE = /\{%(?:(?!\{%)[\s\S])*?%\}/g;
const BARE_TAG_RE = /^\{%\s*(?:else|endif)\s*%\}$/;
const LOGIC_TAG_RE = /\{%\s*(if|else|endif)\b[\s\S]*?%\}/g;

export function templateIssues(template: string): string[] {
	const issues = new Set<string>();
	const text = stripComments(template);
	// A comment opener or closer left after stripping has no partner.
	if (text.includes('{#') || text.includes('#}')) issues.add('Unpaired `{# #}` comment');
	const count = (pattern: RegExp, within = text): number => within.match(pattern)?.length ?? 0;
	// Braces in quoted filter arguments are text, so only the rest are counted.
	const unquoted = text.replace(everyMatch(ARGUMENTS_RE), '');
	if (count(/\{\{/g, unquoted) !== count(/\}\}/g, unquoted)) issues.add('Unbalanced `{{ }}`');
	if (count(/\{%/g) !== count(/%\}/g)) issues.add('Unbalanced `{% %}`');
	for (const [, tag = ''] of text.matchAll(UNSUPPORTED_TAG_RE)) {
		issues.add(`Unsupported tag \`{% ${tag} %}\``);
	}
	for (const [expression, content = ''] of text.matchAll(everyMatch(EXPRESSION_RE))) {
		if (!isValidExpression(content)) issues.add(`Invalid variable expression \`${expression}\``);
		for (const filter of unsupportedFilters(content)) {
			issues.add(
				filter === ''
					? `Empty filter in \`${expression}\``
					: `Unsupported filter \`${filter}\` in \`${expression}\``
			);
		}
		// Jinja joins with nothing, where many templates expect commas, so the separator is asked for.
		if (parseExpression(content).filters.some(({ name, arg }) => name === 'join' && arg === null)) {
			issues.add(
				`\`join\` without a separator in \`${expression}\` joins with nothing; write \`join(',')\` or \`join('')\``
			);
		}
	}
	// An expression split across lines never matches EXPRESSION_RE, so it renders as written.
	if (/\{\{|\}\}/.test(text.replace(everyMatch(EXPRESSION_RE), ''))) {
		issues.add('`{{ }}` split across lines');
	}
	for (const [, condition = ''] of text.matchAll(IF_TAG_RE)) {
		if (!CONDITION_RE.test(condition)) issues.add(`Unsupported condition \`{% if${condition}%}\``);
	}
	// Render copies a tag it can't resolve into the config as written. If tags and unknown
	// keywords have their own messages above.
	for (const [tag] of text.matchAll(TAG_RE)) {
		if (/^\{%\s*if\b/.test(tag) || tag.match(UNSUPPORTED_TAG_RE) || BARE_TAG_RE.test(tag)) continue;
		issues.add(`Unsupported tag \`${tag.replace(/\s*\n\s*/g, ' ')}\``);
	}
	// Tags pair up as written, so the message names the one left over.
	const open: { tag: string; hasElse: boolean }[] = [];
	for (const [tag, keyword] of text.matchAll(LOGIC_TAG_RE)) {
		if (keyword === 'if') {
			open.push({ tag, hasElse: false });
		} else if (keyword === 'else') {
			const top = open.at(-1);
			if (!top || top.hasElse) issues.add(`\`${tag}\` without a matching \`{% if %}\``);
			else top.hasElse = true;
		} else if (!open.pop()) {
			issues.add(`\`${tag}\` without a matching \`{% if %}\``);
		}
	}
	for (const { tag } of open) issues.add(`\`${tag}\` without a matching \`{% endif %}\``);
	return [...issues];
}
