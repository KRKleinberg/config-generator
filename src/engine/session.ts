import { dialects, type DialectId } from './dialect.ts';
import { allowedRange, isFieldTypeId, type Field } from './fields.ts';
import type { SectionRecord } from './sections.ts';
import type { Leader } from './syntax.ts';
import { normalizeLineEndings } from './text.ts';

export interface Session {
	/** null when the session names no platform, so the current one stays. */
	readonly platform: DialectId | null;
	/** The generic platform's comment leader; null when the session has none. */
	readonly leader: Leader | null;
	readonly template: string | null;
	readonly originalTemplate: string | null;
	readonly templateFileName: string;
	readonly varsFileName: string;
	readonly fileFields: ReadonlyMap<string, Field>;
	/** The form's fields as saved, auto-detected ones included. */
	readonly fields: ReadonlyMap<string, Field>;
	readonly values: ReadonlyMap<string, string>;
	readonly sections: readonly SectionRecord[];
}

export type SessionRead =
	| { readonly session: Session; readonly error: null }
	| { readonly session: null; readonly error: string };

type Json = Record<string, unknown>;

// Older 1.x sessions store "" for a template made in the tool, which 1.x loads under this name.
const NEW_TEMPLATE_NAME = 'untitled.template.config';

// The parts of a version 1 file this reads, once validateV1 has passed it.
interface FileV1 {
	readonly dialect?: DialectId;
	readonly leader?: unknown;
	readonly templateSource: string | null;
	readonly originalTemplateSource: string | null;
	readonly templateFileName: string;
	readonly varsFileName: string;
	readonly variableDefs: Readonly<Record<string, Json>>;
	readonly varsFromFile: Readonly<Record<string, Json>>;
	readonly formValues: Json;
	readonly sections: readonly Json[];
}

function isJson(value: unknown): value is Json {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): boolean {
	return value === null || value === undefined || typeof value === 'string';
}

// 1.x read some definition values loosely, so these take what it could use and give null otherwise.
function readFlag(value: unknown): boolean | null {
	if (value === null || value === undefined) return false;
	if (typeof value === 'boolean') return value;
	return typeof value === 'string' && /^\s*(?:true|false)?\s*$/i.test(value)
		? value.trim().toLowerCase() === 'true'
		: null;
}

function readNumber(value: unknown): number | null {
	if (typeof value === 'number') return value;
	if (typeof value !== 'string' || value.trim() === '') return null;
	const number = Number(value);
	return Number.isFinite(number) ? number : null;
}

function isChoice(value: unknown): boolean {
	return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function isDefinition(def: unknown): def is Json {
	if (!isJson(def) || !isText(def['description'])) return false;
	const { choices, range } = def;
	return (
		(choices === null ||
			choices === undefined ||
			(Array.isArray(choices) && choices.every(isChoice))) &&
		// A range that isn't a list was ignored, but one that is starts with two numbers.
		(!Array.isArray(range) ||
			(range.length >= 2 && range.slice(0, 2).every((end) => readNumber(end) !== null))) &&
		readFlag(def['secret']) !== null
	);
}

function validateV1(session: unknown): string | null {
	if (typeof session !== 'object' || session === null) return 'Not a session object';
	const s = session as Json;
	if (s['schemaVersion'] !== 1) return `Unsupported session version: ${String(s['schemaVersion'])}`;
	if (!(s['templateSource'] === null || typeof s['templateSource'] === 'string')) {
		return 'templateSource must be a string or null';
	}
	if (!(s['originalTemplateSource'] === null || typeof s['originalTemplateSource'] === 'string')) {
		return 'originalTemplateSource must be a string or null';
	}
	if (typeof s['templateFileName'] !== 'string') return 'templateFileName must be a string';
	if (typeof s['varsFileName'] !== 'string') return 'varsFileName must be a string';
	for (const key of ['variableDefs', 'varsFromFile', 'formValues']) {
		if (!isJson(s[key])) return `${key} must be an object`;
	}
	const sections = s['sections'];
	if (!Array.isArray(sections)) return 'Session is missing its sections array';
	const dialect = s['dialect'];
	if (dialect !== undefined && (typeof dialect !== 'string' || !Object.hasOwn(dialects, dialect))) {
		return `Unknown platform: ${typeof dialect === 'string' ? dialect : JSON.stringify(dialect)}`;
	}
	for (const section of sections as unknown[]) {
		if (!isJson(section)) return 'Malformed section entry';
		if (!(section['name'] === null || typeof section['name'] === 'string')) {
			return 'Section name must be a string or null';
		}
		if (!isText(section['baselineBody']) || !isText(section['override'])) {
			return 'Section bodies must be strings or null';
		}
	}
	for (const key of ['variableDefs', 'varsFromFile']) {
		for (const [name, def] of Object.entries(s[key] as Json)) {
			if (!isDefinition(def)) return `Malformed definition for ${name} in ${key}`;
		}
	}
	return null;
}

function toLines(text: unknown): string[] | null {
	return typeof text === 'string' ? text.split('\n') : null;
}

function fieldFromV1(name: string, def: Json): Field {
	const text = (key: string): string => {
		const value = def[key];
		return typeof value === 'string' ? value : '';
	};
	const requires = def['requires'];
	// An empty list and a range past the type's bounds are read as in a vars file.
	const choices =
		Array.isArray(def['choices']) && def['choices'].length > 0 ? def['choices'].map(String) : null;
	// A number or boolean counts by its truth, as in 1.x, unless it is the default of a dropdown.
	const scalar = (key: string): string => {
		const value = def[key];
		if (typeof value !== 'number' && typeof value !== 'boolean') return text(key);
		return value || (key === 'default' && choices?.includes(String(value))) ? String(value) : '';
	};
	const typeName = text('type');
	const type = isFieldTypeId(typeName) ? typeName : null;
	const [low = null, high = null] = Array.isArray(def['range']) ? def['range'].map(readNumber) : [];
	const range = low !== null && high !== null ? allowedRange(type, [low, high]) : null;
	let regex: RegExp | null = null;
	try {
		if (text('regex')) regex = new RegExp(text('regex'));
	} catch {
		// 1.x saved the source as typed, so a pattern that no longer compiles checks nothing.
	}
	return {
		name,
		category: text('category'),
		description: text('description'),
		placeholder: text('placeholder'),
		default: scalar('default'),
		// Any other value counts by its truth, as in 1.x's form.
		required: readFlag(def['required']) ?? Boolean(def['required']),
		group: scalar('group') || null,
		requires: Array.isArray(requires)
			? requires.filter((item): item is string => typeof item === 'string')
			: null,
		secret: readFlag(def['secret']) === true,
		type,
		range,
		regex,
		error: text('error') || null,
		choices
	};
}

function fieldsFromV1(defs: FileV1['variableDefs']): Map<string, Field> {
	return new Map(Object.entries(defs).map(([name, def]) => [name, fieldFromV1(name, def)]));
}

/** Reads a session saved by version 1; nothing loads unless every part it uses is valid. */
export function readSessionV1(text: string, newId: () => number): SessionRead {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { session: null, error: 'Not valid JSON' };
	}
	const error = validateV1(parsed);
	if (error !== null) return { session: null, error };
	const file = parsed as FileV1;
	const lf = (template: string | null): string | null =>
		template === null ? null : normalizeLineEndings(template);
	return {
		error: null,
		session: {
			platform: file.dialect ?? null,
			leader: file.leader === '!' || file.leader === '#' ? file.leader : null,
			template: lf(file.templateSource),
			originalTemplate: lf(file.originalTemplateSource),
			templateFileName:
				file.templateFileName || (file.templateSource === null ? '' : NEW_TEMPLATE_NAME),
			varsFileName: file.varsFileName,
			fileFields: fieldsFromV1(file.varsFromFile),
			fields: fieldsFromV1(file.variableDefs),
			values: new Map(
				Object.entries(file.formValues).flatMap(([name, value]) =>
					typeof value === 'string' ? [[name, value]] : []
				)
			),
			sections: file.sections.map((section) => ({
				id: newId(),
				name: typeof section['name'] === 'string' ? section['name'] : null,
				important: section['isImportant'] === true,
				baseline: toLines(section['baselineBody']),
				override: toLines(section['override'])
			}))
		}
	};
}
