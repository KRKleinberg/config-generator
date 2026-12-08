import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { bannerStart, cleanFormatting, cleanOutputLines } from './output.ts';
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
