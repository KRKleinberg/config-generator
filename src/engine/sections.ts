import { bannerCloses, bannerStart, stripBadges } from './output.ts';
import type { Syntax } from './syntax.ts';

export interface Section {
	/** null for the lines before the first marker. */
	readonly name: string | null;
	readonly important: boolean;
	readonly lines: readonly string[];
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
