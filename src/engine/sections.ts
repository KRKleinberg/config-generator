import { bannerCloses, bannerStart, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';
import { stripComments } from './template.ts';
import { everyMatch } from './text.ts';

export interface Section {
	/** null for the lines before the first marker. */
	readonly name: string | null;
	readonly important: boolean;
	readonly lines: readonly string[];
}

export interface SectionRecord {
	readonly id: number;
	readonly name: string | null;
	readonly important: boolean;
	/** The lines as loaded; null for a section an edit added. */
	readonly baseline: readonly string[] | null;
	/** null until the section is edited. */
	readonly override: readonly string[] | null;
}

export interface SectionCard {
	readonly id: number;
	/** Numbered when the name repeats, so each card reads differently. */
	readonly name: string;
	readonly important: boolean;
	readonly body: string;
	readonly edited: boolean;
	/** The lines before the first marker. */
	readonly setup: boolean;
}

interface Marker {
	readonly name: string;
	readonly important: boolean;
}

// A marker counts only on a line that starts outside {# #} and outside banner text.
function markableLines(syntax: Syntax, text: string): { line: string; markable: boolean }[] {
	const lines = text.split('\n');
	const markable: boolean[] = [];
	const visible: string[] = [];
	let inComment = false;
	for (const line of lines) {
		markable.push(!inComment);
		let shown = '';
		let at = 0;
		while (at < line.length) {
			const next = line.indexOf(inComment ? '#}' : '{#', at);
			if (!inComment) shown += line.slice(at, next === -1 ? undefined : next);
			if (next === -1) break;
			inComment = !inComment;
			at = next + 2;
		}
		visible.push(shown);
	}
	const joined = visible.join('\n');
	const sent = (syntax.stripsBadges ? stripBadges(syntax, joined) : joined).split('\n');
	// A banner that never closes hides no markers; the paste warnings report it.
	const neverCloses = new Set<string>();
	for (let i = 0; i < lines.length; i++) {
		const delimiter = bannerStart(syntax, sent[i] ?? '')?.delimiter;
		if (!delimiter || neverCloses.has(delimiter)) continue;
		let end = i + 1;
		while (end < lines.length && !bannerCloses(syntax, sent[end] ?? '', delimiter)) end++;
		if (end === lines.length) {
			neverCloses.add(delimiter);
			continue;
		}
		markable.fill(false, i + 1, end + 1);
		i = end;
	}
	return lines.map((line, i) => ({ line, markable: markable[i] ?? false }));
}

function readMarker({ section }: Syntax, line: string): Marker | null {
	const [, leaders = '', name = ''] = section.exec(line) ?? [];
	return leaders ? { name: name.trim(), important: leaders.length >= 5 } : null;
}

export function markerLine({ comment }: Syntax, name: string, important: boolean): string {
	return `${comment.repeat(important ? 5 : 3)} ${name}`;
}

export function hasMarker(syntax: Syntax, text: string): boolean {
	return markableLines(syntax, text).some(
		({ line, markable }) => markable && readMarker(syntax, line) !== null
	);
}

/** Rewrites each marker in its canonical form, so a fresh load doesn't read as edited. */
export function canonicalMarkers(syntax: Syntax, template: string): string {
	return markableLines(syntax, template)
		.map(({ line, markable }) => {
			const marker = markable ? readMarker(syntax, line) : null;
			return marker ? markerLine(syntax, marker.name, marker.important) : line;
		})
		.join('\n');
}

export function parseSections(syntax: Syntax, template: string): Section[] {
	const sections: { name: string | null; important: boolean; lines: string[] }[] = [
		{ name: null, important: false, lines: [] }
	];
	for (const { line, markable } of markableLines(syntax, template)) {
		const marker = markable ? readMarker(syntax, line) : null;
		if (marker) sections.push({ ...marker, lines: [] });
		else sections.at(-1)?.lines.push(line);
	}
	// The lines before the first marker are a section only when there are some.
	return sections.filter(({ name, lines }) => name !== null || lines.length > 0);
}

export function joinSections(syntax: Syntax, sections: readonly Section[]): string {
	return sections
		.flatMap(({ name, important, lines }) =>
			name === null ? lines : [markerLine(syntax, name, important), ...lines]
		)
		.join('\n');
}

export function recordsFromTemplate(
	syntax: Syntax,
	template: string,
	newId: () => number
): SectionRecord[] {
	return parseSections(syntax, template).map(({ name, important, lines }) => ({
		id: newId(),
		name,
		important,
		baseline: lines,
		override: null
	}));
}

export function recordLines({ baseline, override }: SectionRecord): readonly string[] {
	// A record with neither body, which 1.x sessions hold, is an empty line.
	return override ?? baseline ?? [''];
}

export function joinRecords(syntax: Syntax, records: readonly SectionRecord[]): string {
	return joinSections(
		syntax,
		records.map((record) => ({ ...record, lines: recordLines(record) }))
	);
}

function trimBlankEdges(text: string): string {
	return text.replace(/^\n+/, '').replace(/\n+$/, '');
}

export function sectionCards(syntax: Syntax, records: readonly SectionRecord[]): SectionCard[] {
	const cards: SectionCard[] = [];
	const seen = new Map<string, number>();
	for (const record of records) {
		const { id, name, important } = record;
		const body = trimBlankEdges(recordLines(record).join('\n'));
		const edited = record.override !== null;
		if (name === null) {
			// Setup gets a card so copying section by section can't skip it. A line of badges alone is a
			// comment line, so stripping comments drops it too.
			const shown = stripComments(body);
			const dropsBadges = syntax.stripsBadges || syntax.stripsComments;
			if ((dropsBadges ? shown.replace(everyMatch(syntax.badge), '') : shown).trim()) {
				cards.push({ id, name: 'Setup', important: false, body, edited, setup: true });
			}
			continue;
		}
		if (!body.trim()) continue;
		const count = (seen.get(name) ?? 0) + 1;
		seen.set(name, count);
		cards.push({
			id,
			name: count > 1 ? `${name} (${String(count)})` : name,
			important,
			body,
			edited,
			setup: false
		});
	}
	// Without a named section the template counts as sectionless, so it shows whole.
	return cards.some(({ setup }) => !setup) ? cards : [];
}

function bodyText(lines: readonly string[] | null): string {
	return (lines ?? []).join('\n');
}

// Blank lines added or dropped at either end are no edit.
function sameBody(a: string, b: string): boolean {
	return trimBlankEdges(a) === trimBlankEdges(b);
}

// Only the last section holds the template's final newline, so moving one there is no edit.
function withoutFinalNewline(text: string, last: boolean): string {
	return last ? text.replace(/\n$/, '') : text;
}

export function editSection(
	records: readonly SectionRecord[],
	id: number,
	text: string
): SectionRecord[] {
	return records.map((record) =>
		record.id === id ? { ...record, override: text.split('\n') } : record
	);
}

export function resetSection(records: readonly SectionRecord[], id: number): SectionRecord[] {
	// A section an edit added has nothing to go back to, so it goes.
	return records.flatMap((record) => {
		if (record.id !== id) return [record];
		return record.baseline === null ? [] : [{ ...record, override: null }];
	});
}

export function hasEdits(
	syntax: Syntax,
	records: readonly SectionRecord[],
	template: string
): boolean {
	return (
		records.some(({ override }) => override !== null) || joinRecords(syntax, records) !== template
	);
}

/** Matches each section of an edited template to the record it came from, so ids and baselines survive. */
export function matchEdit(
	syntax: Syntax,
	prior: readonly SectionRecord[],
	text: string,
	newId: () => number,
	trimTolerant = false
): SectionRecord[] {
	const blocks = parseSections(syntax, text).map((section) => ({
		...section,
		body: section.lines.join('\n')
	}));
	const priorBodies = prior.map((record) => recordLines(record).join('\n'));
	const assigned = new Map<number, number>();
	const used = new Set<number>();
	const claim = (block: number, record: number): void => {
		assigned.set(block, record);
		used.add(record);
	};
	// Unchanged sections first, then sections that kept their name.
	blocks.forEach(({ name, body }, i) => {
		const j = prior.findIndex((r, j) => !used.has(j) && r.name === name && priorBodies[j] === body);
		if (j !== -1) claim(i, j);
	});
	blocks.forEach(({ name }, i) => {
		if (assigned.has(i)) return;
		const j = prior.findIndex((r, j) => !used.has(j) && r.name === name);
		if (j !== -1) claim(i, j);
	});
	// A rename keeps its record only when exactly one unmatched record has the same body.
	blocks.forEach(({ body }, i) => {
		if (assigned.has(i) || body.trim() === '') return;
		const [only, ...others] = prior.flatMap((_r, j) =>
			!used.has(j) && priorBodies[j] === body ? [j] : []
		);
		if (only !== undefined && others.length === 0) claim(i, only);
	});
	return blocks.map(({ name, important, lines, body }, i) => {
		const j = assigned.get(i);
		const record = j === undefined ? undefined : prior[j];
		if (j === undefined || record === undefined) {
			return { id: newId(), name, important, baseline: null, override: lines };
		}
		const baseline = bodyText(record.baseline);
		const unchanged = trimTolerant
			? sameBody(body, baseline)
			: withoutFinalNewline(body, i === blocks.length - 1) ===
				withoutFinalNewline(baseline, j === prior.length - 1);
		return {
			id: record.id,
			name,
			important,
			baseline: record.baseline,
			override: unchanged ? null : lines
		};
	});
}

/** A typed marker splits the section; an edit that only changes blank edge lines is dropped. */
export function commitSectionEdit(
	syntax: Syntax,
	records: readonly SectionRecord[],
	id: number,
	newId: () => number
): SectionRecord[] {
	const record = records.find((candidate) => candidate.id === id);
	if (record === undefined || record.override === null) return [...records];
	const text = record.override.join('\n');
	if (hasMarker(syntax, text)) {
		return matchEdit(syntax, records, joinRecords(syntax, records), newId, true);
	}
	if (!sameBody(text, bodyText(record.baseline))) return [...records];
	return records.map((candidate) =>
		candidate === record ? { ...record, override: null } : candidate
	);
}
