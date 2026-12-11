import { dialects, type DialectId } from './dialect.ts';
import { isFieldTypeId, type Field, type Range } from './fields.ts';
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
			if (
				!isJson(def) ||
				!isText(def['description']) ||
				!(def['choices'] === null || def['choices'] === undefined || Array.isArray(def['choices']))
			) {
				return `Malformed definition for ${name} in ${key}`;
			}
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
	const list = (key: string): string[] | null => {
		const value = def[key];
		return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : null;
	};
	const [low, high] = Array.isArray(def['range']) ? (def['range'] as unknown[]) : [];
	const range: Range | null =
		typeof low === 'number' && typeof high === 'number' ? [low, high] : null;
	const typeName = text('type');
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
		default: text('default'),
		required: def['required'] === true,
		group: text('group') || null,
		requires: list('requires'),
		secret: def['secret'] === true,
		type: isFieldTypeId(typeName) ? typeName : null,
		range,
		regex,
		error: text('error') || null,
		choices: list('choices')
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
			templateFileName: file.templateFileName,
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
