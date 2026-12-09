import { bannerCloses, bannerStart, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';
import { stripComments } from './template.ts';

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
	return override ?? baseline ?? [];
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
			// Setup gets a card so copying section by section can't skip it.
			if (stripComments(body).replace(syntax.badge, '').trim()) {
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
