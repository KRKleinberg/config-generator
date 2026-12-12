import { VAR_NAME_RE } from './expression.ts';

const KEYS = [
	'description',
	'placeholder',
	'default',
	'type',
	'choices',
	'regex',
	'error',
	'category',
	'required',
	'group',
	'range',
	'requires',
	'secret'
] as const;

export type VarsKey = (typeof KEYS)[number];

export interface VarsSetting {
	readonly value: string;
	readonly line: number;
}

export interface VarsEntry {
	readonly name: string;
	readonly line: number;
	readonly settings: ReadonlyMap<VarsKey, VarsSetting>;
}

export interface VarsIssue {
	/** 1-based, as editors show it. */
	readonly line: number;
	readonly severity: 'error' | 'warning';
	readonly message: string;
}

export interface VarsFile {
	readonly entries: ReadonlyMap<string, VarsEntry>;
	readonly issues: readonly VarsIssue[];
}

// Trimmed after matching, so no two quantifiers compete for the same spaces.
const HEADER_RE = /^\s*\[(.*)\]\s*$/s;
const LINE_BREAK_RE = /[\n\r\u2028\u2029]/;
const SETTING_RE = /^\s*(\w+)\s*=\s*(.*)$/;

function isVarsKey(key: string): key is VarsKey {
	return (KEYS as readonly string[]).includes(key);
}

function unquote(value: string): string {
	return value.replace(/^["'](.*)["']$/, '$1');
}

export function inlineList(value: string): string[] | null {
	const [, items] = /^\[(.*)\]$/.exec(value) ?? [];
	if (items === undefined) return null;
	return items
		.split(',')
		.map((item) => unquote(item.trim()))
		.filter((item) => item !== '');
}

// As in YAML: # at line start or after whitespace starts a comment; quotes only wrap a whole value.
function withoutComment(line: string): string {
	const valueStart = /^\s*\w+\s*=\s*/.exec(line)?.[0].length;
	let quote = '';
	for (let i = 0; i < line.length; i++) {
		const char = line.charAt(i);
		if (quote) {
			if (char === quote) quote = '';
		} else if (i === valueStart && (char === '"' || char === "'")) {
			quote = char;
		} else if (char === '#' && (i === 0 || /\s/.test(line.charAt(i - 1)))) {
			return line.slice(0, i);
		}
	}
	return line;
}

export function parseVarsFile(text: string): VarsFile {
	const entries = new Map<string, VarsEntry>();
	const issues: VarsIssue[] = [];
	const report = (line: number, severity: VarsIssue['severity'], message: string): void => {
		issues.push({ line, severity, message });
	};
	let current: { name: string; settings: Map<VarsKey, VarsSetting> } | undefined;
	for (const [index, raw] of text.split('\n').entries()) {
		const line = index + 1;
		const content = withoutComment(raw).trimEnd();
		if (content.trim() === '') continue;
		const inside = HEADER_RE.exec(content)?.[1] ?? '';
		// Spaces alone still make a header, named by the last one so it is reported as invalid. A line
		// break may pad a name but never be part of one.
		const name = inside.trim() || inside.split(LINE_BREAK_RE).join('').slice(-1);
		if (name !== '' && !LINE_BREAK_RE.test(name)) {
			if (!VAR_NAME_RE.test(name)) {
				report(
					line,
					'warning',
					`Invalid variable name '${name}' (only letters, digits, \`_\`, \`.\`, \`-\`)`
				);
			}
			if (entries.has(name)) report(line, 'error', `Duplicate variable name: '${name}'`);
			// A repeated name replaces the earlier entry but keeps its place.
			current = { name, settings: new Map() };
			entries.set(name, { name, line, settings: current.settings });
			continue;
		}
		const [, key, value = ''] = SETTING_RE.exec(content) ?? [];
		if (key === undefined) {
			report(line, 'error', 'Unrecognized syntax');
		} else if (!current) {
			report(line, 'error', `\`${key}\` appears before any \`[VAR_NAME]\` header`);
		} else if (!isVarsKey(key)) {
			report(line, 'error', `Unrecognized key \`${key}\``);
		} else {
			if (current.settings.has(key)) {
				report(line, 'warning', `Duplicate key \`${key}\` for '${current.name}'`);
			}
			if (/^["']/.test(value) && (value.length === 1 || !value.endsWith(value.charAt(0)))) {
				report(line, 'warning', `Unbalanced quotes in \`${key}\` for '${current.name}'`);
			}
			current.settings.set(key, { value: unquote(value), line });
		}
	}
	return { entries, issues };
}
