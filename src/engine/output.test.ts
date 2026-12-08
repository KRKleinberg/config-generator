import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { bannerStart, cleanFormatting, cleanOutputLines, stripBadges } from './output.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);
const eos = compileSyntax(dialects.eos, defaultOutputSettings);
const generic = compileSyntax(dialects.generic, defaultOutputSettings);

describe('bannerStart', () => {
	it('waits for the captured delimiter', () => {
		expect(bannerStart(ios, 'banner motd ^C')).toEqual({ delimiter: '^', at: 12 });
	});

	it('has no delimiter left when the banner closes on its opening line', () => {
		expect(bannerStart(ios, 'banner login #Hi#')?.delimiter).toBeNull();
	});

	it('uses a fixed delimiter where the platform has one', () => {
		expect(bannerStart(eos, 'banner motd')?.delimiter).toBe('EOF');
	});

	it('ignores other lines', () => {
		expect(bannerStart(ios, 'hostname x')).toBeNull();
	});
});

describe('cleanOutputLines', () => {
	it('drops sections, comment lines, inline comments and indentation', () => {
		expect(cleanOutputLines(ios, '!!! Base\n! note\ninterface Gi1\n shutdown ! off')).toBe(
			'interface Gi1\nshutdown'
		);
	});

	it('keeps a bare leader, which answers device prompts', () => {
		expect(cleanOutputLines(ios, 'a\n  !  \nb')).toBe('a\n!\nb');
	});

	it('keeps the leader inside free-form text', () => {
		expect(cleanOutputLines(ios, ' description Uplink ! 1')).toBe('description Uplink ! 1');
	});

	it('keeps a leader inside double quotes as text', () => {
		expect(cleanOutputLines(ios, ' action 1.0 syslog msg "Port down ! check" ! notify')).toBe(
			'action 1.0 syslog msg "Port down ! check"'
		);
		expect(cleanOutputLines(ios, 'set "open ! quote')).toBe('set "open');
	});

	it('keeps banner text as written', () => {
		expect(cleanOutputLines(ios, ' banner motd ^C\n  Hi ! there\n^C\n hostname x')).toBe(
			'banner motd ^C\n  Hi ! there\n^C\nhostname x'
		);
	});

	it('keeps Generic lines as written, apart from sections', () => {
		expect(cleanOutputLines(generic, '!!! Base\n  keep ! this')).toBe('  keep ! this');
	});
});

describe('cleanFormatting', () => {
	it('trims line ends and blank edges', () => {
		expect(cleanFormatting(ios, '\n  a  \nb \n\n')).toBe('a\nb');
	});

	it("keeps Generic's first indentation", () => {
		expect(cleanFormatting(generic, '\n  a  \n')).toBe('  a');
	});
});

describe('stripBadges', () => {
	it('drops badges and lines that held only badges', () => {
		expect(stripBadges(ios, 'hostname x !NOTE: first\n!TODO: check\n\nend')).toBe(
			'hostname x \n\nend'
		);
	});

	it('ends a badge that starts inside quotes at the closing quote', () => {
		expect(stripBadges(ios, 'set "a !TAG: b" c')).toBe('set "a " c');
	});

	it('keeps badges in banner text but not on its opening and closing lines', () => {
		expect(stripBadges(ios, 'banner motd ^ !A: x\nHi !B: y\n^ !C: z')).toBe(
			'banner motd ^ \nHi !B: y\n^ '
		);
	});

	it('closes a fixed-delimiter banner on a line that is the delimiter once badges go', () => {
		expect(stripBadges(eos, 'banner motd\nHi\nEOF !END: x\nhostname y !Y: z')).toBe(
			'banner motd\nHi\nEOF \nhostname y '
		);
	});
});
