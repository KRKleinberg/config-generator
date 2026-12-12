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

const LIST_KEYS = new Set<string>(['choices', 'requires'] satisfies VarsKey[]);

function isQuoteChar(char: string): boolean {
	return char === '"' || char === "'";
}

// An apostrophe inside a word (Don't) is no quote.
function isQuote(text: string, i: number): boolean {
	const char = text.charAt(i);
	if (char === '"') return true;
	return char === "'" && !(/\w/.test(text.charAt(i - 1)) && /\w/.test(text.charAt(i + 1)));
}

// A quote wraps a list item when a quote of the same kind ends the item, so the apostrophe in '90s
// is text. Quotes of that kind in between belong to the item (19" rack), and so do commas, unless
// one follows such a quote.
function itemQuoteEnd(text: string, open: number, itemEnd: RegExp): number {
	const quote = text.charAt(open);
	let inner = false;
	for (let i = open + 1; i < text.length; i++) {
		const char = text.charAt(i);
		if (char === ',' && inner) return -1;
		if (char !== quote || !isQuote(text, i)) continue;
		itemEnd.lastIndex = i + 1;
		if (itemEnd.test(text)) return i;
		inner = true;
	}
	return -1;
}

interface ListItem {
	readonly text: string;
	readonly quoted: boolean;
}

function listItems(list: string): ListItem[] {
	const items: ListItem[] = [];
	let itemStart = 0;
	let textStart = 0;
	let quoted = false;
	for (let i = 0; i < list.length; i++) {
		const char = list.charAt(i);
		if (i === textStart && /\s/.test(char)) {
			textStart++;
		} else if (i === textStart && isQuoteChar(char)) {
			const close = itemQuoteEnd(list, i, /\s*(?:,|$)/y);
			quoted = close !== -1;
			i = Math.max(i, close);
		} else if (char === ',') {
			items.push({ text: list.slice(itemStart, i).trim(), quoted });
			itemStart = textStart = i + 1;
			quoted = false;
		}
	}
	items.push({ text: list.slice(itemStart).trim(), quoted });
	return items;
}

const LIST_RE = /^\[(.*)\]$/;

export function inlineList(value: string): string[] | null {
	const [, items] = LIST_RE.exec(value) ?? [];
	if (items === undefined) return null;
	return listItems(items)
		.map(({ text, quoted }) => (quoted ? text.slice(1, -1) : text))
		.filter((item) => item !== '');
}

function valueStart(line: string): number {
	return /^\s*\w+\s*=\s*/.exec(line)?.[0].length ?? -1;
}

// As in YAML: # at line start or after whitespace starts a comment, and quotes wrap only a whole
// value or a whole item of a list.
function commentStart(line: string): number {
	const start = valueStart(line);
	const key = /^\s*(\w+)/.exec(line)?.[1] ?? '';
	const list = LIST_KEYS.has(key) && line.charAt(start) === '[';
	let textStart = list ? start + 1 : start;
	for (let i = 0; i < line.length; i++) {
		const char = line.charAt(i);
		if (i === textStart && /\s/.test(char)) {
			textStart++;
		} else if (i === textStart && isQuoteChar(char)) {
			const close = list ? itemQuoteEnd(line, i, /\s*[,\]]/y) : line.indexOf(char, i + 1);
			if (close === -1 && !list) return -1;
			i = Math.max(i, close);
		} else if (list && char === ',') {
			textStart = i + 1;
		} else if (char === '#' && (i === 0 || /\s/.test(line.charAt(i - 1)))) {
			return i;
		}
	}
	return -1;
}

// A quote that opens a value or a list item must close it. An apostrophe that starts a word in a
// list item ('90s) is text, as it was before items could be quoted.
function hasUnbalancedQuotes(key: string, value: string): boolean {
	const list = LIST_KEYS.has(key) ? LIST_RE.exec(value)?.[1] : undefined;
	if (list === undefined) {
		return isQuoteChar(value.charAt(0)) && (value.length === 1 || !value.endsWith(value.charAt(0)));
	}
	return listItems(list).some(
		({ text, quoted }) => !quoted && isQuoteChar(text.charAt(0)) && !/^'\w/.test(text)
	);
}

// A quoted phrase opens and closes at a word's edge, so 12" or '90s opens none.
const PHRASE_RE = /(?<!\w)(?:"[^"\n]*"|'(?:[^'\n]|(?<=\w)'(?=\w))*')(?!\w)/g;

// A phrase opens before the comment and closes after it, so the # was likely meant as text.
function cutsQuotedPhrase(line: string, cut: number): boolean {
	return [...line.matchAll(PHRASE_RE)].some(
		({ 0: phrase, index }) => index < cut && cut < index + phrase.length
	);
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
		const cut = commentStart(raw);
		const content = (cut === -1 ? raw : raw.slice(0, cut)).trimEnd();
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
					/^[\w.-]+$/.test(name)
						? `Invalid variable name '${name}' (must start with a letter or \`_\`)`
						: `Invalid variable name '${name}' (only letters, digits, \`_\`, \`.\`, \`-\`)`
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
			if (hasUnbalancedQuotes(key, value)) {
				report(line, 'warning', `Unbalanced quotes in \`${key}\` for '${current.name}'`);
			} else if (cut !== -1 && cutsQuotedPhrase(raw, cut)) {
				const whole = LIST_KEYS.has(key) && value.startsWith('[') ? 'item' : 'value';
				report(
					line,
					'warning',
					`Comment starts inside quotes in \`${key}\` for '${current.name}'; quote the whole ${whole} to keep the #`
				);
			}
			current.settings.set(key, { value: unquote(value), line });
		}
	}
	return { entries, issues };
}
