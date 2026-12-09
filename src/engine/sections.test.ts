import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import {
	canonicalMarkers,
	hasMarker,
	joinSections,
	markerLine,
	parseSections
} from './sections.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);
const hash = compileSyntax(dialects.generic, defaultOutputSettings, '#');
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
