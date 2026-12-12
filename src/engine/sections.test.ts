import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import {
	canonicalMarkers,
	commitSectionEdit,
	editSection,
	hasEdits,
	hasMarker,
	joinRecords,
	joinSections,
	markerLine,
	matchEdit,
	parseSections,
	recordsFromTemplate,
	resetSection,
	sectionCards,
	type SectionRecord
} from './sections.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);
const hash = compileSyntax(dialects.generic, defaultOutputSettings, '#');
const counter = (): (() => number) => {
	let next = 0;
	return () => next++;
};
const edit = (records: SectionRecord[], index: number, text: string): SectionRecord[] =>
	records.map((record, i) => (i === index ? { ...record, override: text.split('\n') } : record));
const keepBadges = compileSyntax(dialects.ios, { ...defaultOutputSettings, stripBadges: false });

describe('parseSections', () => {
	it('splits at markers and keeps the lines before the first one', () => {
		expect(
			parseSections(ios, '{{ X }}\n!!! Base\nhostname a\n!!!!! Check first\nshow version\n')
		).toEqual([
			{ name: null, important: false, lines: ['{{ X }}'] },
			{ name: 'Base', important: false, lines: ['hostname a'] },
			{ name: 'Check first', important: true, lines: ['show version', ''] }
		]);
	});

	it('reads no markers in comments or banner text', () => {
		expect(
			parseSections(ios, 'banner motd ^\n!!! Text\n^\n{#\n!!! Hidden\n#}\n!!! Real').map(
				({ name }) => name
			)
		).toEqual([null, 'Real']);
	});

	it('ends banner text at the closing line', () => {
		expect(
			parseSections(ios, 'banner motd ^\nbanner exec #\n!!! Closing ^\n!!! A\n#').map(
				({ name }) => name
			)
		).toEqual([null, 'A']);
	});

	it('finds banners in the text that is sent', () => {
		expect(parseSections(ios, '{# note #}banner motd ^\n!!! A\n^').map(({ name }) => name)).toEqual(
			[null]
		);
		expect(parseSections(ios, 'banner motd !NOTE: later\n!!! A').map(({ name }) => name)).toEqual([
			null,
			'A'
		]);
		expect(
			parseSections(keepBadges, 'banner motd !NOTE: later\n!!! A').map(({ name }) => name)
		).toEqual([null]);
	});

	it('reads a fixed-delimiter banner from the opener that is sent', () => {
		const eos = compileSyntax(dialects.eos, defaultOutputSettings);
		expect(
			parseSections(eos, 'banner motd ! note\n!!! A\n  EOF\n!!! B').map(({ name }) => name)
		).toEqual([null, 'B']);
	});

	it('reads markers after a banner that never closes', () => {
		expect(parseSections(ios, 'banner motd ^\n!!! A').map(({ name }) => name)).toEqual([null, 'A']);
	});

	it('follows the comment leader', () => {
		expect(parseSections(hash, '### A\n!!! B').map(({ name }) => name)).toEqual(['A']);
	});
});

describe('markers', () => {
	it('marks a section important from five leaders', () => {
		expect(
			parseSections(ios, '!!!! Four\n!!!!! Five').map(({ name, important }) => [name, important])
		).toEqual([
			['Four', false],
			['Five', true]
		]);
	});

	it('writes markers with three leaders, or five when important', () => {
		expect(markerLine(ios, 'A', false)).toBe('!!! A');
		expect(markerLine(hash, 'A', true)).toBe('##### A');
	});

	it('rewrites each marker in canonical form', () => {
		expect(canonicalMarkers(ios, '!!!   Base  \n!!!!!!! Check\n{#\n!!!  Hidden\n#}')).toBe(
			'!!! Base\n!!!!! Check\n{#\n!!!  Hidden\n#}'
		);
	});

	it('finds a marker only where it splits a section', () => {
		expect(hasMarker(ios, 'x\n!!! A')).toBe(true);
		expect(hasMarker(ios, '{#\n!!! A\n#}\n!!!\n  !!! B')).toBe(false);
	});
});

describe('joinSections', () => {
	it('puts parsed sections back together as written', () => {
		for (const template of [
			'',
			'x\n',
			'pre\n!!! A\nx\n!!!!! B\n',
			'!!! A\n!!! B\nx',
			'!!! A\n\n!!! B'
		]) {
			expect(joinSections(ios, parseSections(ios, template))).toBe(template);
		}
	});
});

describe('records', () => {
	it('starts each section unedited, with a new id', () => {
		expect(recordsFromTemplate(ios, 'pre\n!!! A\nx', counter())).toEqual([
			{ id: 0, name: null, important: false, baseline: ['pre'], override: null },
			{ id: 1, name: 'A', important: false, baseline: ['x'], override: null }
		]);
	});

	it('joins edited sections in place', () => {
		const records = recordsFromTemplate(ios, '!!! A\n!!! B\nx\n!!! C\ny', counter());

		expect(joinRecords(ios, records)).toBe('!!! A\n!!! B\nx\n!!! C\ny');
		expect(joinRecords(ios, edit(records, 1, 'x2\nx3'))).toBe('!!! A\n!!! B\nx2\nx3\n!!! C\ny');
	});

	it('gives a record with no body an empty line', () => {
		const records = [
			{ id: 0, name: null, important: false, baseline: null, override: null },
			{ id: 1, name: 'A', important: false, baseline: null, override: ['x'] }
		];

		expect(joinRecords(ios, records)).toBe('\n!!! A\nx');
	});
});

describe('sectionCards', () => {
	const cards = (template: string, records = recordsFromTemplate(ios, template, counter())) =>
		sectionCards(ios, records).map(({ name, body, edited }) => [name, body, edited]);

	it('numbers repeated names and skips empty sections', () => {
		expect(cards('!!! A\n\n  x\n\n!!! B\n  \n!!! A\ny\n')).toEqual([
			['A', '  x', false],
			['A (2)', 'y', false]
		]);
	});

	it('shows Setup only when it holds more than comments and badges', () => {
		expect(cards('{# note #}\n!NOTE: x\n!!! A\ny').map(([name]) => name)).toEqual(['A']);
		expect(cards('hostname a\n!!! A\ny').map(([name]) => name)).toEqual(['Setup', 'A']);
	});

	it('shows Setup when its badges stay in the config', () => {
		const generic = compileSyntax(dialects.generic, {
			...defaultOutputSettings,
			stripBadges: false
		});
		const records = recordsFromTemplate(generic, '!NOTE: sent as written\n!!! A\ny', counter());
		expect(sectionCards(generic, records).map(({ name }) => name)).toEqual(['Setup', 'A']);
	});

	it('shows no Setup for badges alone when comment lines are stripped', () => {
		const records = recordsFromTemplate(keepBadges, '!NOTE: a comment line\n!!! A\ny', counter());
		expect(sectionCards(keepBadges, records).map(({ name }) => name)).toEqual(['A']);
	});

	it('shows no cards without a named section', () => {
		expect(cards('hostname a\n!!! Empty\n')).toEqual([]);
	});

	it('marks edited sections', () => {
		const records = recordsFromTemplate(ios, '!!! A\nx\n!!! B\ny', counter());

		expect(cards('', edit(records, 1, 'z'))).toEqual([
			['A', 'x', false],
			['B', 'z', true]
		]);
	});
});

describe('matchEdit', () => {
	const rows = (records: SectionRecord[]) =>
		records.map(({ id, name, override }) => [id, name, override?.join('\n') ?? null]);
	const match = (template: string, text: string, trimTolerant = false) => {
		const newId = counter();
		return rows(
			matchEdit(ios, recordsFromTemplate(ios, template, newId), text, newId, trimTolerant)
		);
	};

	it('keeps the records of unchanged, renamed and edited sections', () => {
		expect(
			match('!!! A\nx\n!!! B\ny\n!!! C\nz', '!!! A\nx\n!!! B2\ny\n!!! C\nz2\n!!! D\nw')
		).toEqual([
			[0, 'A', null],
			[1, 'B2', null],
			[2, 'C', 'z2'],
			[3, 'D', 'w']
		]);
	});

	it('matches unchanged sections before names', () => {
		expect(match('!!! A\nx\n!!! A\ny', '!!! A\ny\n!!! A\nx')).toEqual([
			[1, 'A', null],
			[0, 'A', null]
		]);
	});

	it('keeps a renamed record when no other unmatched record has its body', () => {
		expect(match('!!! A\nx\n!!! B\nx', '!!! A\nx\n!!! C\nx')).toEqual([
			[0, 'A', null],
			[1, 'C', null]
		]);
	});

	it('gives a rename a new record when its body is not unique', () => {
		expect(match('!!! A\nx\n!!! B\nx', '!!! C\nx')).toEqual([[2, 'C', 'x']]);
	});

	it('reads moving the last section as no edit', () => {
		expect(match('!!! A\nx\n!!! B\ny\n', '!!! B\ny\n!!! A\nx\n')).toEqual([
			[1, 'B', null],
			[0, 'A', null]
		]);
	});

	it('ignores blank edge lines only when asked', () => {
		expect(match('!!! A\nx\n!!! B\ny', '!!! A\n\nx\n\n!!! B\ny', true)).toEqual([
			[0, 'A', null],
			[1, 'B', null]
		]);
		expect(match('!!! A\nx\n!!! B\ny', '!!! A\n\nx\n\n!!! B\ny')[0]).toEqual([0, 'A', '\nx\n']);
	});
});

describe('section edits', () => {
	const names = (records: SectionRecord[]) => records.map(({ id, name }) => [id, name]);

	it('splits a section at a typed marker', () => {
		const newId = counter();
		const records = editSection(
			recordsFromTemplate(ios, '!!! A\nx\n!!! B\ny', newId),
			0,
			'x\n!!! A2\nx2'
		);

		expect(names(commitSectionEdit(ios, records, 0, newId))).toEqual([
			[0, 'A'],
			[2, 'A2'],
			[1, 'B']
		]);
	});

	it('ignores blank edge lines when a split matches the rest', () => {
		const newId = counter();
		const records = editSection(
			recordsFromTemplate(ios, '!!! A\nx\n!!! B\ny', newId),
			0,
			'\nx\n!!! A2'
		);

		expect(
			commitSectionEdit(ios, records, 0, newId).map(({ name, override }) => [name, override])
		).toEqual([
			['A', null],
			['A2', []],
			['B', null]
		]);
	});

	it('drops an edit that only changes blank edge lines', () => {
		const newId = counter();
		const records = editSection(recordsFromTemplate(ios, '!!! A\nx', newId), 0, '\nx\n\n');

		expect(commitSectionEdit(ios, records, 0, newId)[0]?.override).toBeNull();
	});

	it('resets an edit, or removes a section an edit added', () => {
		const newId = counter();
		const records = matchEdit(
			ios,
			recordsFromTemplate(ios, '!!! A\nx', newId),
			'!!! A\nx2\n!!! N\nn',
			newId
		);

		expect(resetSection(records, 0).map(({ name, override }) => [name, override])).toEqual([
			['A', null],
			['N', ['n']]
		]);
		expect(names(resetSection(records, 1))).toEqual([[0, 'A']]);
	});

	it('sees edits in bodies, names and order', () => {
		const template = '!!! A\n!!! B\nx';
		const newId = counter();
		const records = recordsFromTemplate(ios, template, newId);

		expect(hasEdits(ios, records, template)).toBe(false);
		expect(hasEdits(ios, editSection(records, 1, 'x'), template)).toBe(true);
		expect(hasEdits(ios, matchEdit(ios, records, '!!! A\n!!! C\nx', newId), template)).toBe(true);
	});
});
