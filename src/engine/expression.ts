export type Values = ReadonlyMap<string, string>;

export interface Filter {
	readonly name: string;
	readonly arg: string | null;
}

export interface Expression {
	readonly base: string;
	readonly members: readonly string[] | null;
	readonly filters: readonly Filter[];
	/** Filter parts that do not parse; evaluation skips them. */
	readonly malformed: readonly string[];
}

export interface Evaluation {
	readonly text: string;
	/** False when the value is blank and no default filter applies. */
	readonly filled: boolean;
}

type Value =
	| { readonly list: false; readonly value: string }
	| { readonly list: true; readonly value: readonly string[] };

type Apply = (current: Value, arg: string | null) => Value;

export const EXPRESSION_RE = /\{\{(.+?)\}\}/g;
// An argument is a quoted string, where a backslash escapes the next character.
const FILTER_RE = /^(\w+)(?:\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*\))?$/;
export const VAR_NAME_RE = /^\w[\w.-]*$/;

function splitOnPipe(chain: string): string[] {
	const parts: string[] = [];
	let current = '';
	let quote = '';
	let escaped = false;
	for (const ch of chain) {
		if (escaped) escaped = false;
		else if (quote && ch === '\\') escaped = true;
		else if (!quote && (ch === "'" || ch === '"')) quote = ch;
		else if (quote && ch === quote) quote = '';
		else if (!quote && ch === '|') {
			parts.push(current);
			current = '';
			continue;
		}
		current += ch;
	}
	parts.push(current);
	return parts;
}

function listMembers(base: string): string[] | null {
	if (!base.startsWith('[') || !base.endsWith(']')) return null;
	return base
		.slice(1, -1)
		.split(',')
		.map((member) => member.trim());
}

export function parseExpression(content: string): Expression {
	const expr = content.trim();
	let depth = 0;
	let pipe = -1;
	for (let i = 0; i < expr.length && pipe === -1; i++) {
		if (expr[i] === '[') depth++;
		else if (expr[i] === ']') depth--;
		else if (expr[i] === '|' && depth === 0) pipe = i;
	}
	const base = (pipe === -1 ? expr : expr.slice(0, pipe)).trim();
	const filters: Filter[] = [];
	const malformed: string[] = [];
	if (pipe !== -1) {
		for (const part of splitOnPipe(expr.slice(pipe + 1))) {
			const match = FILTER_RE.exec(part.trim());
			// As in Jinja, \\, \' and \" stand for the character itself.
			const arg = (match?.[2] ?? match?.[3])?.replace(/\\(['"\\])/g, '$1') ?? null;
			if (match?.[1]) filters.push({ name: match[1], arg });
			else malformed.push(part.trim());
		}
	}
	return { base, members: listMembers(base), filters, malformed };
}

function map(current: Value, fn: (text: string) => string): Value {
	return current.list
		? { list: true, value: current.value.map(fn) }
		: { list: false, value: fn(current.value) };
}

const FILTERS: ReadonlyMap<string, Apply> = new Map<string, Apply>([
	// Blank counts as unset, unlike Jinja's default, which only replaces undefined.
	[
		'default',
		(current, arg) =>
			current.list
				? { list: true, value: current.value.length > 0 ? current.value : [arg ?? ''] }
				: { list: false, value: current.value.trim() ? current.value : (arg ?? '') }
	],
	['upper', (current) => map(current, (text) => text.toUpperCase())],
	['lower', (current) => map(current, (text) => text.toLowerCase())],
	['trim', (current) => map(current, (text) => text.trim())],
	[
		'join',
		(current, arg) =>
			current.list ? { list: false, value: current.value.join(arg ?? '') } : current
	]
]);

export function evaluateExpression(content: string, values: Values): Evaluation {
	const { base, members, filters } = parseExpression(content);
	let current: Value = members
		? {
				list: true,
				value: members.map((name) => values.get(name) ?? '').filter((text) => text.trim() !== '')
			}
		: { list: false, value: values.get(base) ?? '' };
	let filled = current.list ? current.value.length > 0 : current.value.trim() !== '';
	for (const filter of filters) {
		current = FILTERS.get(filter.name)?.(current, filter.arg) ?? current;
		if (filter.name === 'default') filled = true;
	}
	return { text: current.list ? current.value.join(',') : current.value, filled };
}

/** A list counts only when it names at least one variable and nothing else. */
export function isValidExpression(content: string): boolean {
	const { base, members } = parseExpression(content);
	const names = members?.filter((name) => name !== '');
	return names
		? names.length > 0 && names.every((name) => VAR_NAME_RE.test(name))
		: VAR_NAME_RE.test(base);
}

export function unsupportedFilters(content: string): string[] {
	const { filters, malformed } = parseExpression(content);
	return [...malformed, ...filters.map(({ name }) => name).filter((name) => !FILTERS.has(name))];
}

export function expressionVariables(content: string): string[] {
	const { base, members } = parseExpression(content);
	if (members) return members.filter((name) => VAR_NAME_RE.test(name));
	return VAR_NAME_RE.test(base) ? [base] : [];
}

/** Stands in for an unfilled value: the variables it needs, without filters. */
export function simplifyExpression(content: string): string {
	const expr = content.trim();
	const end = expr.indexOf(']');
	if (expr.startsWith('[') && end !== -1) {
		const names = expr
			.slice(1, end)
			.split(',')
			.map((name) => name.trim());
		return names.length > 2
			? `{{${names.slice(0, 2).join(', ')}, ...}}`
			: `{{${names.join(', ')}}}`;
	}
	const pipe = expr.indexOf('|');
	return pipe === -1 ? `{{ ${expr} }}` : `{{ ${expr.slice(0, pipe).trim()} }}`;
}
