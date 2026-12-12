import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { compileSyntax, defaultOutputSettings, markerLeader } from './syntax.ts';

describe('compileSyntax', () => {
	it("uses the platform's leader", () => {
		expect(compileSyntax(dialects.junos, defaultOutputSettings, '!').comment).toBe('#');
	});

	it("uses the template's leader for Generic, which keeps lines as written", () => {
		const syntax = compileSyntax(dialects.generic, defaultOutputSettings, '#');
		expect(syntax.comment).toBe('#');
		expect(syntax.stripsComments).toBe(false);
		expect(syntax.stripsIndent).toBe(false);
	});

	it('matches named sections but not divider rows', () => {
		const { section } = compileSyntax(dialects.ios, defaultOutputSettings);
		expect(section.test('!!! Uplinks')).toBe(true);
		expect(section.test('!!!!!!!!')).toBe(false);
	});

	it('matches badges after whitespace only', () => {
		const { badge } = compileSyntax(dialects.ios, defaultOutputSettings);
		expect(badge.exec('hostname x !TODO: check')?.[0]).toBe('!TODO: check');
		expect(badge.test('secret P@ss!NOTE:1')).toBe(false);
	});

	it('shares regexes that give the same answer on every call', () => {
		const { badge, inlineComment } = compileSyntax(dialects.ios, defaultOutputSettings);
		expect([badge.test('x !A: b'), badge.test('x !A: b')]).toEqual([true, true]);
		expect([inlineComment.test('x ! b'), inlineComment.test('x ! b')]).toEqual([true, true]);
	});

	it('adds site freeform commands, escaped', () => {
		const settings = { ...defaultOutputSettings, freeformCommands: ['my-cmd', 'a.b'] };
		const { freeform } = compileSyntax(dialects.ios, settings);
		expect(freeform.test('  my-cmd note ! kept')).toBe(true);
		expect(freeform.test('description x')).toBe(true);
		expect(freeform.test('axb')).toBe(false);
	});
});

describe('markerLeader', () => {
	it('follows the named markers', () => {
		expect(markerLeader('### System\n### Interfaces\n!!! Other')).toBe('#');
	});

	it('breaks a tie with badges', () => {
		expect(markerLeader('!!! A\n### B\nhostname x #STIG: 1')).toBe('#');
	});

	it('defaults to !', () => {
		expect(markerLeader('hostname x')).toBe('!');
	});

	it('ignores template comments', () => {
		expect(markerLeader('{#\n### A\n### B\n#}\n!!! C')).toBe('!');
	});
});
