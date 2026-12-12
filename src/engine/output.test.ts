import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { bannerStart, cleanFormatting, cleanOutputLines, stripBadges } from './output.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';
import { token } from './tokens.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);
const eos = compileSyntax(dialects.eos, defaultOutputSettings);
const junos = compileSyntax(dialects.junos, defaultOutputSettings);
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

	it('reads a fixed-delimiter opener as it is sent', () => {
		expect(bannerStart(eos, 'banner motd ! set by the template')).toEqual({
			delimiter: 'EOF',
			at: 10
		});
		const keepComments = compileSyntax(dialects.eos, {
			...defaultOutputSettings,
			stripComments: false
		});
		expect(bannerStart(keepComments, 'banner motd ! set by the template')).toBeNull();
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

	it('opens and closes a quoted string only at the edge of a word', () => {
		expect(cleanOutputLines(ios, 'alias exec p show 5" ! loose "y"')).toBe('alias exec p show 5"');
		expect(cleanOutputLines(ios, 'set " ! a "b" ! c')).toBe('set "');
		expect(cleanOutputLines(junos, 'set snmp location "Rack #1"; # note')).toBe(
			'set snmp location "Rack #1";'
		);
	});

	it('treats a value as a word and skips escaped quotes', () => {
		const value = token(0);
		expect(cleanOutputLines(ios, `show ${value}" ! note "`)).toBe(`show ${value}"`);
		expect(cleanOutputLines(ios, `set "a ! b"${value} ! c`)).toBe('set "a');
		expect(cleanOutputLines(junos, 'set host-name "a \\"b\\" # c" # note')).toBe(
			'set host-name "a \\"b\\" # c"'
		);
	});

	it('keeps banner text as written', () => {
		expect(cleanOutputLines(ios, ' banner motd ^C\n  Hi ! there\n^C\n hostname x')).toBe(
			'banner motd ^C\n  Hi ! there\n^C\nhostname x'
		);
	});

	it('sends a fixed-delimiter banner its opener and closing line as bare commands', () => {
		expect(cleanOutputLines(eos, 'banner motd ! note\n  Hi ! there\n  EOF\n hostname x ! y')).toBe(
			'banner motd\n  Hi ! there\nEOF\nhostname x'
		);
		expect(cleanOutputLines(eos, 'banner motd\nHi\nEOF ! end\nhostname x ! y')).toBe(
			'banner motd\nHi\nEOF\nhostname x'
		);
	});

	it('reads a Junos freeform word only before the comment', () => {
		expect(cleanOutputLines(junos, 'set system host-name r1 # the description of r1')).toBe(
			'set system host-name r1'
		);
		expect(cleanOutputLines(junos, 'set interfaces ge-0/0/0 description uplink # to core')).toBe(
			'set interfaces ge-0/0/0 description uplink # to core'
		);
		expect(cleanOutputLines(junos, 'set snmp location "the key room" # note')).toBe(
			'set snmp location "the key room"'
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

	it('keeps the first indentation when indentation is sent', () => {
		const indented = { ...defaultOutputSettings, stripIndent: false };
		for (const id of ['ios', 'nxos', 'eos', 'junos'] as const) {
			const syntax = compileSyntax(dialects[id], indented);
			expect(cleanFormatting(syntax, '\n \n  a  \n b\n\n'), id).toBe('  a\n b');
		}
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

	it('counts only quotes that open or close a string', () => {
		expect(stripBadges(ios, 'description 19" rack !TODO: confirm "A" side')).toBe(
			'description 19" rack '
		);
		expect(stripBadges(ios, 'set 5" "a !TAG: b" c')).toBe('set 5" "a " c');
	});

	it('takes the comment a badge starts along with it', () => {
		expect(stripBadges(ios, 'set " x !TAG: a"b ! c 5"\ndescription a !TAG: b ! c')).toBe(
			'set " x \ndescription a ! c'
		);
		expect(stripBadges(junos, 'set " a #TAG: z "x y" # c "\nset x #TAG: z description # b')).toBe(
			'set " a \nset x '
		);
		expect(stripBadges(ios, '!TODO: fix "the !NOTE: x" later\n! a !TAG: b "c" d')).toBe(
			'!" later\n! a '
		);
	});

	it('keeps a comment line one where comments are sent', () => {
		const sendsComments = compileSyntax(dialects.ios, {
			...defaultOutputSettings,
			stripComments: false
		});
		const hashGeneric = compileSyntax(dialects.generic, defaultOutputSettings, '#');
		expect(stripBadges(sendsComments, '!TODO: fix "the !NOTE: x" later')).toBe('!" later');
		expect(stripBadges(hashGeneric, '#TODO: check "a #NOTE: b" c')).toBe('#" c');
	});

	it('keeps a banner delimiter that a badge starts on', () => {
		expect(stripBadges(ios, 'banner motd !\nHi\nx !END: y\nhostname h')).toBe(
			'banner motd !\nHi\nx !\nhostname h'
		);
		expect(stripBadges(ios, 'banner motd !Hi!END: y\nhostname h')).toBe(
			'banner motd !Hi!\nhostname h'
		);
	});

	it('drops the closing delimiter of an opening line whose opening delimiter a badge takes', () => {
		expect(stripBadges(ios, 'banner motd !NOTE: x !END: y\n hostname h\n!!! A')).toBe(
			'banner motd \n hostname h\n!!! A'
		);
		expect(stripBadges(ios, 'banner login !HI: there!NOTE: later\nhostname h')).toBe(
			'banner login \nhostname h'
		);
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
