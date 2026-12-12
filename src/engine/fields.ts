import { VAR_NAME_RE } from './expression.ts';
import { templateVariables } from './template.ts';
import {
	inlineList,
	parseVarsFile,
	type VarsEntry,
	type VarsFile,
	type VarsIssue,
	type VarsKey
} from './vars.ts';

export type FieldTypeId = 'int' | 'ipv4' | 'mask' | 'wildcard' | 'vlan' | 'hostname';

export type Range = readonly [low: number, high: number];

export interface FieldType {
	readonly numeric: boolean;
	readonly bounds: Range | null;
	readonly test: (value: string) => boolean;
	readonly error: string;
}

export interface FieldRules {
	readonly type: FieldTypeId | null;
	readonly range: Range | null;
	readonly regex: RegExp | null;
	readonly error: string | null;
	readonly choices: readonly string[] | null;
}

export interface Field extends FieldRules {
	readonly name: string;
	readonly category: string;
	readonly description: string;
	readonly placeholder: string;
	readonly default: string;
	readonly required: boolean;
	readonly group: string | null;
	readonly requires: readonly string[] | null;
	readonly secret: boolean;
}

export interface Fields {
	readonly fields: ReadonlyMap<string, Field>;
	readonly issues: readonly VarsIssue[];
}

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`^(?:${OCTET}\\.){3}${OCTET}$`);
const DIGITS_RE = /^\d+$/;
const VLAN_IDS: Range = [1, 4094];

function ipv4Bits(address: string): number {
	return address.split('.').reduce((bits, octet) => bits * 256 + Number(octet), 0);
}

// True for 0...01...1; the bitwise and wraps through int32, so all 32 ones count too.
function lowOnes(bits: number): boolean {
	return ((bits + 1) & bits) === 0;
}

function inside(value: number, [low, high]: Range): boolean {
	return value >= low && value <= high;
}

export const fieldTypes: Readonly<Record<FieldTypeId, FieldType>> = {
	int: {
		numeric: true,
		bounds: null,
		test: (value) => DIGITS_RE.test(value),
		error: 'Enter a whole number'
	},
	ipv4: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value),
		error: 'Enter an IPv4 address such as 10.0.0.1'
	},
	mask: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value) && lowOnes(~ipv4Bits(value) >>> 0),
		error: 'Enter a subnet mask such as 255.255.255.0'
	},
	wildcard: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value) && lowOnes(ipv4Bits(value)),
		error: 'Enter a wildcard mask such as 0.0.0.255'
	},
	vlan: {
		numeric: true,
		bounds: VLAN_IDS,
		test: (value) => DIGITS_RE.test(value) && inside(Number(value), VLAN_IDS),
		error: 'Enter a VLAN from 1 to 4094'
	},
	hostname: {
		numeric: false,
		bounds: null,
		test: (value) => /^[A-Za-z](?:[\w-]{0,61}[A-Za-z0-9])?$/.test(value),
		error:
			'Letters, digits, hyphens and underscores; start with a letter and end with a letter or digit, 63 at most'
	}
};

function rangeError(type: FieldTypeId | null, [low, high]: Range): string {
	return `Enter a ${type === 'vlan' ? 'VLAN' : 'number'} from ${String(low)} to ${String(high)}`;
}

export function fieldError(value: string, rules: FieldRules): string | null {
	const text = value.trim();
	// A dropdown can only hold its own options, so type, range and regex don't apply.
	if (text === '' || rules.choices !== null) return null;
	const { type, range, regex, error } = rules;
	if (type !== null && !fieldTypes[type].test(text)) {
		return error ?? (range ? rangeError(type, range) : fieldTypes[type].error);
	}
	if (range && !inside(Number(text), range)) return error ?? rangeError(type, range);
	if (regex && !regex.test(text)) return error ?? 'Invalid format';
	return null;
}

type Report = (key: VarsKey, severity: VarsIssue['severity'], message: string) => void;

const TYPE_IDS = Object.keys(fieldTypes).map((id) => `\`${id}\``);
const TYPE_LIST = `${TYPE_IDS.slice(0, -1).join(', ')} or ${TYPE_IDS.at(-1) ?? ''}`;

export function isFieldTypeId(id: string): id is FieldTypeId {
	return Object.hasOwn(fieldTypes, id);
}

interface PatternChar {
	readonly at: number;
	readonly char: string;
	readonly depth: number;
}

// The characters that shape a pattern, outside escapes and character classes, each with the
// number of groups around it.
function* patternChars(source: string): Generator<PatternChar> {
	let depth = 0;
	let inClass = false;
	for (let at = 0; at < source.length; at++) {
		const char = source.charAt(at);
		if (char === '\\') at++;
		else if (inClass) inClass = char !== ']';
		else if (char === '[') inClass = true;
		else {
			if (char === ')') depth--;
			yield { at, char, depth };
			if (char === '(') depth++;
		}
	}
}

// True when the group opening at 0 closes at the end: (^\d+$), not (^a)|(b$).
function wrapsWhole(source: string): boolean {
	if (!source.startsWith('(')) return false;
	for (const { at, char, depth } of patternChars(source)) {
		if (char === ')' && depth === 0) return at === source.length - 1;
	}
	return false;
}

// The alternatives split at each | outside a group: ^a|b$ has two, ^(a|b)$ one.
function branches(source: string): string[] {
	const bars = [...patternChars(source)]
		.filter(({ char, depth }) => char === '|' && depth === 0)
		.map(({ at }) => at);
	return [-1, ...bars].map((bar, i) => source.slice(bar + 1, bars[i] ?? source.length));
}

// True when the pattern ends with the $ anchor, not with an escaped \$.
function endsWithAnchor(source: string): boolean {
	return source.endsWith('$') && [...patternChars(source)].at(-1)?.at === source.length - 1;
}

// A group's opening with its name or flags: (, (?:, (?<name>, (?i:. Lookarounds keep theirs.
const GROUP_OPEN_RE = /^\((?:\?(?:<(?![=!])[^>]*>|[a-z]*(?:-[a-z]+)?:))?/;

// Every alternative must hold both anchors, so ^a$|^b$ counts and ^a|b$ does not.
function isAnchored(source: string): boolean {
	const pending = [source];
	for (let core = pending.pop(); core !== undefined; core = pending.pop()) {
		const parts = branches(core);
		if (parts.length > 1) {
			for (const part of parts) pending.push(part);
		} else if (wrapsWhole(core)) {
			pending.push(core.replace(GROUP_OPEN_RE, '').slice(0, -1));
		} else if (!core.startsWith('^') || !endsWithAnchor(core)) {
			return false;
		}
	}
	return true;
}

/** The part of a range that its type allows, or null when the type allows none of it. */
export function allowedRange(type: FieldTypeId | null, [low, high]: Range): Range | null {
	const bounds = type === null ? null : fieldTypes[type].bounds;
	if (bounds === null) return [low, high];
	const range: Range = [Math.max(low, bounds[0]), Math.min(high, bounds[1])];
	return range[0] <= range[1] ? range : null;
}

function readRange(
	name: string,
	text: string,
	type: FieldTypeId | null,
	report: Report
): Range | null {
	const [, low, high] = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(text) ?? [];
	if (low === undefined || high === undefined || Number(low) > Number(high)) {
		report(
			'range',
			'error',
			`Invalid \`range\` for '${name}'; use \`low-high\`, such as \`2-4094\``
		);
		return null;
	}
	if (type === null || !fieldTypes[type].numeric) {
		report('range', 'warning', `\`range\` for '${name}' needs \`type = int\` or \`type = vlan\``);
		return null;
	}
	const typed: Range = [Number(low), Number(high)];
	const range = allowedRange(type, typed);
	const { bounds } = fieldTypes[type];
	if (bounds && range?.join() !== typed.join()) {
		const allowed = `${type} ${String(bounds[0])}-${String(bounds[1])}`;
		report(
			'range',
			'warning',
			range
				? `\`range\` for '${name}' goes past ${allowed}, so it is cut to ${range.join('-')}`
				: `\`range\` for '${name}' is outside ${allowed}, so it is ignored`
		);
	}
	return range;
}

function compileRegex(name: string, source: string, report: Report): RegExp | null {
	let regex: RegExp;
	try {
		regex = new RegExp(source);
	} catch {
		report('regex', 'error', `Invalid \`regex\` for '${name}': \`${source}\``);
		return null;
	}
	if (!isAnchored(source)) {
		report(
			'regex',
			'warning',
			`\`regex\` for '${name}' isn't anchored with \`^\` and \`$\`, so it can match part of a value`
		);
	}
	return regex;
}

// Advisory checks: the field works as built even when one fails.
function checkField(
	{ name, default: fallback, type, range, regex, choices }: Field,
	settings: VarsEntry['settings'],
	report: Report
): void {
	const get = (key: VarsKey): string => settings.get(key)?.value ?? '';
	for (const key of ['required', 'secret'] as const) {
		if (settings.has(key) && !/^(?:true|false)$/i.test(get(key).trim())) {
			report(key, 'warning', `\`${key}\` for '${name}' must be \`true\` or \`false\``);
		}
	}
	if (get('secret').trim().toLowerCase() === 'true' && choices) {
		report('secret', 'warning', `\`secret\` is ignored for '${name}' because it has \`choices\``);
	}
	if (get('error') && !get('regex') && !type && !range) {
		report(
			'error',
			'warning',
			`\`error\` for '${name}' has no effect without \`regex\`, \`type\` or \`range\``
		);
	}
	// A default fills the field at load, which switches its group on.
	if (get('group') && fallback) {
		report(
			'default',
			'warning',
			`\`default\` for '${name}' makes group '${get('group')}' required from the start`
		);
	}
	// The form checks a typed value without its outer spaces, but a dropdown option as it is.
	const value = fallback.trim();
	if (choices) {
		if (choices.length < 2) {
			report('choices', 'warning', `\`choices\` for '${name}' needs at least two options`);
		}
		if (new Set(choices).size !== choices.length) {
			report('choices', 'warning', `\`choices\` for '${name}' has duplicate options`);
		}
		if (get('regex') || get('type') || get('range')) {
			report(
				'choices',
				'warning',
				`\`regex\`, \`type\` and \`range\` are ignored for '${name}' because it has \`choices\``
			);
		}
		if (fallback && !choices.includes(fallback)) {
			report('default', 'warning', `\`default\` for '${name}' is not one of its \`choices\``);
		}
	} else if (value) {
		if (type && !fieldTypes[type].test(value)) {
			report('default', 'warning', `\`default\` for '${name}' is not a valid \`${type}\``);
		} else if (range && !inside(Number(value), range)) {
			report('default', 'warning', `\`default\` for '${name}' is outside its \`range\``);
		}
		if (regex && !regex.test(value)) {
			report('default', 'warning', `\`default\` for '${name}' fails its own \`regex\``);
		}
	}
}

function buildField({ name, line, settings }: VarsEntry, issues: VarsIssue[]): Field {
	const get = (key: VarsKey): string => settings.get(key)?.value ?? '';
	const report: Report = (key, severity, message) => {
		issues.push({ line: settings.get(key)?.line ?? line, severity, message });
	};
	const typeName = get('type');
	const type = isFieldTypeId(typeName) ? typeName : null;
	if (typeName && !type) {
		report('type', 'warning', `Unknown type \`${typeName}\` for '${name}' (use ${TYPE_LIST})`);
	}
	const list = get('choices') ? inlineList(get('choices')) : null;
	if (get('choices') && !list) {
		report(
			'choices',
			'error',
			`Invalid \`choices\` for '${name}'; must be inline: \`[opt1, opt2]\``
		);
	}
	// A dropdown without options could never be filled, so the field takes text instead.
	if (list?.length === 0) {
		report('choices', 'warning', `\`choices\` for '${name}' is empty, so it is ignored`);
	}
	const choices = list?.length === 0 ? null : list;
	const field: Field = {
		name,
		category: get('category'),
		description: get('description'),
		placeholder: get('placeholder'),
		default: get('default'),
		// Group members start optional; the group makes them required.
		required: settings.has('required')
			? get('required').trim().toLowerCase() !== 'false'
			: !get('group'),
		group: get('group') || null,
		requires: get('requires') ? (inlineList(get('requires')) ?? [get('requires').trim()]) : null,
		secret: get('secret').trim().toLowerCase() === 'true' && !choices,
		type,
		range: get('range') ? readRange(name, get('range'), type, report) : null,
		regex: get('regex') ? compileRegex(name, get('regex'), report) : null,
		error: get('error') || null,
		choices
	};
	checkField(field, settings, report);
	return field;
}

function checkAcrossFields(
	fields: ReadonlyMap<string, Field>,
	entries: VarsFile['entries']
): VarsIssue[] {
	const issues: VarsIssue[] = [];
	const warn = (name: string, key: VarsKey, message: string): void => {
		const entry = entries.get(name);
		issues.push({
			line: entry?.settings.get(key)?.line ?? entry?.line ?? 0,
			severity: 'warning',
			message
		});
	};
	// The form starts a heading whenever the category changes; a field without one stays under the last.
	const headings = new Set<string>();
	let heading = '';
	for (const { name, category } of fields.values()) {
		if (!category || category === heading) continue;
		if (headings.has(category)) {
			warn(
				name,
				'category',
				`Category '${category}' returns after '${heading}', so the form shows its heading twice`
			);
		}
		headings.add(category);
		heading = category;
	}
	const groups = new Map<string, string[]>();
	for (const { name, group } of fields.values()) {
		if (group) groups.set(group, [...(groups.get(group) ?? []), name]);
	}
	for (const [group, [first = '', ...others]] of groups) {
		if (others.length === 0) warn(first, 'group', `Group '${group}' has only one member`);
	}
	for (const { name, requires } of fields.values()) {
		for (const target of requires ?? []) {
			if (target === name) {
				warn(name, 'requires', `\`requires\` for '${name}' names itself`);
			} else if (!fields.has(target)) {
				warn(
					name,
					'requires',
					`\`requires\` for '${name}' names '${target}', which this file doesn't define`
				);
			}
		}
	}
	return issues;
}

export function buildFields(file: VarsFile): Fields {
	const fields = new Map<string, Field>();
	const issues: VarsIssue[] = [];
	for (const entry of file.entries.values()) {
		const field = buildField(entry, issues);
		// No template can use an invalid name, so it gets no field; the vars file warns about it.
		if (VAR_NAME_RE.test(entry.name)) fields.set(entry.name, field);
	}
	issues.push(...checkAcrossFields(fields, file.entries));
	return { fields, issues: issues.toSorted((a, b) => a.line - b.line) };
}

export function readVarsFile(text: string): Fields {
	const file = parseVarsFile(text);
	const { fields, issues } = buildFields(file);
	return { fields, issues: [...file.issues, ...issues].toSorted((a, b) => a.line - b.line) };
}

// The vars file defines the form, so variables it misses are optional, under their own heading.
function detectedField(name: string, besideFile: boolean): Field {
	return {
		name,
		category: besideFile ? 'Auto-detected' : '',
		description: besideFile ? 'Found in template but not in vars file' : '',
		placeholder: '',
		default: '',
		required: !besideFile,
		group: null,
		requires: null,
		secret: false,
		type: null,
		range: null,
		regex: null,
		error: null,
		choices: null
	};
}

/** The vars file's fields, then one for each template variable the file leaves out. */
export function withTemplateFields(
	fields: ReadonlyMap<string, Field>,
	template: string
): Map<string, Field> {
	const form = new Map(fields);
	for (const name of templateVariables(template)) {
		if (!form.has(name)) form.set(name, detectedField(name, fields.size > 0));
	}
	return form;
}
