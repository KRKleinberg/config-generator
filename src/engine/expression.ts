export type Values = ReadonlyMap<string, string>;

export interface Filter {
	readonly name: string;
	readonly arg: string | null;
}

export interface Expression {
	readonly base: string;
	readonly members: readonly string[] | null;
	readonly filters: readonly Filter[];
}

export interface Evaluation {
	readonly text: string;
	readonly filled: boolean;
}

type Value =
	| { readonly list: false; readonly value: string }
	| { readonly list: true; readonly value: readonly string[] };

const FILTER_RE = /^(\w+)(?:\(\s*['"](.*?)['"]\s*\))?$/;
const VAR_NAME_RE = /^\w[\w.-]*$/;

function splitOnPipe(chain: string): string[] {
	const parts: string[] = [];
	let current = '';
	let quote = '';
	for (const ch of chain) {
		if (!quote && (ch === "'" || ch === '"')) quote = ch;
		else if (quote && ch === quote) quote = '';
		else if (!quote && ch === '|') {
			parts.push(current);
			current = '';
			continue;
		}
		current += ch;
	}
	if (current.trim()) parts.push(current);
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
	if (pipe !== -1) {
		for (const part of splitOnPipe(expr.slice(pipe + 1))) {
			const match = FILTER_RE.exec(part.trim());
			if (match?.[1]) filters.push({ name: match[1], arg: match[2] ?? null });
		}
	}
	return { base, members: listMembers(base), filters };
}

function map(current: Value, fn: (text: string) => string): Value {
	return current.list
		? { list: true, value: current.value.map(fn) }
		: { list: false, value: fn(current.value) };
}

function applyFilter({ name, arg }: Filter, current: Value): Value {
	switch (name) {
		case 'default':
			if (current.list)
				return { list: true, value: current.value.length > 0 ? current.value : [arg ?? ''] };
			return { list: false, value: current.value.trim() ? current.value : (arg ?? '') };
		case 'upper':
			return map(current, (text) => text.toUpperCase());
		case 'lower':
			return map(current, (text) => text.toLowerCase());
		case 'trim':
			return map(current, (text) => text.trim());
		case 'join':
			return current.list ? { list: false, value: current.value.join(arg ?? ',') } : current;
		default:
			return current;
	}
}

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
		current = applyFilter(filter, current);
		if (filter.name === 'default') filled = true;
	}
	return { text: current.list ? current.value.join(',') : current.value, filled };
}

export function expressionVariables(content: string): string[] {
	const { base, members } = parseExpression(content);
	if (members) return members.filter((name) => VAR_NAME_RE.test(name));
	return VAR_NAME_RE.test(base) ? [base] : [];
}

// Stands in for an unfilled value: the variables it needs, without filters.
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
