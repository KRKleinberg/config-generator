import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { renderConfig } from './render.ts';
import { compileSyntax, defaultOutputSettings, type OutputSettings } from './syntax.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);
const values = new Map([
	['HOST', 'sw-01'],
	['SECRET', 'P@ss!NOTE:1 ! x'],
	['VOICE', '']
]);

describe('renderConfig', () => {
	it('renders values, conditionals and comments into config text', () => {
		const template =
			'{# base #}\nhostname {{ HOST | upper }} !NOTE: first\n{% if VOICE %}\nvoice\n{% endif %}\n end ! done\n';
		expect(renderConfig(template, values, ios).config).toBe('hostname SW-01\nend');
	});

	it('never reads a value as a comment or badge', () => {
		expect(renderConfig('username admin secret {{ SECRET }}', values, ios).config).toBe(
			'username admin secret P@ss!NOTE:1 ! x'
		);
	});

	it('sends the first line indented as written when indentation is kept', () => {
		const indented = compileSyntax(dialects.ios, { ...defaultOutputSettings, stripIndent: false });
		const { config, warnings } = renderConfig(
			'\t interface Gi1\n  description x\n',
			values,
			indented
		);

		expect(config).toBe('\t interface Gi1\n  description x');
		expect(warnings).toEqual([
			{ line: 0, message: 'Contains Tab (terminal completion, unless escaped with Ctrl-V)' }
		]);
	});

	it('keeps comments, indentation or badges when their setting is off', () => {
		const template =
			'  hostname {{ HOST }} ! name\n! note\n!TODO: check\n interface Gi1 !TODO: check\n';
		const render = (settings: Partial<OutputSettings>, dialect = dialects.ios) =>
			renderConfig(
				template,
				values,
				compileSyntax(dialect, { ...defaultOutputSettings, ...settings })
			).config;

		expect(render({})).toBe('hostname sw-01\ninterface Gi1');
		expect(render({ stripComments: false })).toBe('hostname sw-01 ! name\n! note\ninterface Gi1');
		expect(render({ stripIndent: false })).toBe('  hostname sw-01\n interface Gi1');
		// A kept badge is still a comment.
		expect(render({ stripBadges: false })).toBe('hostname sw-01\ninterface Gi1');
		expect(render({ stripComments: false, stripBadges: false })).toBe(
			'hostname sw-01 ! name\n! note\n!TODO: check\ninterface Gi1 !TODO: check'
		);
		// Generic always keeps comments and indentation.
		expect(render({}, dialects.generic)).toBe('  hostname sw-01 ! name\n! note\n interface Gi1');
		expect(render({ stripBadges: false }, dialects.generic)).toBe(
			'  hostname sw-01 ! name\n! note\n!TODO: check\n interface Gi1 !TODO: check'
		);
	});

	it('sends a token mark that the template holds as written', () => {
		const { config, warnings } = renderConfig(
			'description a\u{E000}\u{E001}\u{E000}b {{ HOST }}',
			values,
			ios
		);

		expect(config).toBe('description a\u{E000}\u{E001}\u{E000}b sw-01');
		expect(warnings.map(({ message }) => message)).toContain(
			'Contains Non-ASCII character `\u{E000}`'
		);
	});

	it('keeps a stray quote inside its own expression', () => {
		const template = "description {{ DESC | default('none) }} on {{ PORT | default('Gi0/1') }}";

		expect(renderConfig(template, new Map([['DESC', 'uplink']]), ios).config).toBe(
			'description uplink on Gi0/1'
		);
	});

	it('reads no value or condition for a name that starts with a digit', () => {
		const template = 'x {{ 10 }}\n{% if 10 %}\ny\n{% endif %}\nz {{ X\u{E000} }}';
		const { config, warnings } = renderConfig(template, new Map([['10', 'ten']]), ios);

		expect(config).toBe(template);
		expect(warnings.map(({ line }) => line)).toEqual([0, 1, 3, 4, 4]);
	});

	it('copies an unfilled expression unchanged', () => {
		expect(renderConfig('ntp server {{ NTP | trim }}\nx {{ HOST ! }}', values, ios).config).toBe(
			'ntp server {{ NTP | trim }}\nx {{ HOST ! }}'
		);
	});

	it('warns when a value ends a banner early', () => {
		const ending = new Map([
			['MOTD', 'a^b'],
			['END', 'EOF']
		]);
		const eos = compileSyntax(dialects.eos, defaultOutputSettings);
		const message = (delimiter: string) =>
			`Value contains the banner delimiter \`${delimiter}\`; the device ends the banner there`;

		expect(renderConfig('banner motd ^\n{{ MOTD }}\n^', ending, ios).warnings).toEqual([
			{ line: 1, message: message('^') }
		]);
		expect(renderConfig('banner motd\n{{ END }}\nEOF', ending, eos).warnings).toEqual([
			{ line: 1, message: message('EOF') }
		]);
		expect(renderConfig('banner motd 0\n{{ HOST }}\n0', values, ios).warnings).toEqual([
			{ line: 1, message: message('0') }
		]);
	});

	it('reads an EOS banner opener and closing line as they are sent', () => {
		const eos = compileSyntax(dialects.eos, defaultOutputSettings);
		const messages = (template: string) =>
			renderConfig(template, new Map(), eos).warnings.map(({ message }) => message);
		expect(messages('banner motd ! r\u{E9}sum\u{E9}\ntext\nEOF')).toEqual([]);
		expect(messages('banner motd ! note\ntext')).toEqual([
			'Banner delimiter `EOF` never closes; every line after it is banner text'
		]);
		expect(messages('banner motd\ntext\n\tEOF\nbanner login\ntext\n\u00a0EOF')).toEqual([]);
		const commented = 'banner motd ! site banner\nWelcome\nEOF ! end of banner\nhostname x ! y';
		expect(renderConfig(commented, new Map(), eos)).toEqual({
			config: 'banner motd\nWelcome\nEOF\nhostname x',
			warnings: []
		});
	});

	it('reads a banner whose opener takes its name or delimiter from a value', () => {
		const banner = new Map([
			['KIND', 'motd'],
			['DELIMITER', '^C']
		]);
		const text = '\n  Hi ! there !NOTE: x\n';
		expect(
			renderConfig(`banner motd {{ DELIMITER }}${text}{{ DELIMITER }}\nend ! cut`, banner, ios)
		).toEqual({ config: 'banner motd ^C\n  Hi ! there !NOTE: x\n^C\nend', warnings: [] });
		expect(renderConfig(`banner {{ KIND }} ^C${text}^C\nend ! cut`, banner, ios).config).toBe(
			'banner motd ^C\n  Hi ! there !NOTE: x\n^C\nend'
		);
		const eos = compileSyntax(dialects.eos, defaultOutputSettings);
		expect(renderConfig(`banner {{ KIND }}${text}EOF\nend ! cut`, banner, eos).config).toBe(
			'banner motd\n  Hi ! there !NOTE: x\nEOF\nend'
		);
	});

	it('closes a banner where a value holds its delimiter again, when the delimiter is a value', () => {
		const caret = new Map([['D', '^']]);
		expect(
			renderConfig('banner motd {{ D }}Hi !NOTE: x{{ D }}\nend ! cut', caret, ios).config
		).toBe('banner motd ^Hi ^\nend');
		expect(
			renderConfig('banner motd {{ D }}\n  Hi ! x\n{{ D }} 100^\nend ! cut', caret, ios)
		).toEqual({
			config: 'banner motd ^\n  Hi ! x\n^ 100^\nend',
			warnings: []
		});
		expect(renderConfig('banner motd {{ D }}\nHi', caret, ios).warnings).toEqual([
			{ line: 0, message: 'Banner delimiter `^` never closes; every line after it is banner text' }
		]);
	});

	it('keeps the rest of a banner value, and an unfilled one, as written', () => {
		const opener = new Map([['D', '^ !NOTE: kept']]);
		expect(renderConfig('banner motd {{ D }}\nHi ! there\n^\nend ! cut', opener, ios).config).toBe(
			'banner motd ^ !NOTE: kept\nHi ! there\n^\nend'
		);
		expect(renderConfig('banner motd {{ D }}\nend ! cut', new Map(), ios).config).toBe(
			'banner motd {{ D }}\nend'
		);
	});

	it('never reads a delimiter value that is the comment leader as the start of a badge', () => {
		const bang = new Map([['D', '!']]);
		expect(
			renderConfig(
				'banner motd {{ D }}WARNING: authorized only\n  more text\n{{ D }}\nhostname h',
				bang,
				ios
			).config
		).toBe('banner motd !WARNING: authorized only\n  more text\n!\nhostname h');
	});

	it('reads a banner opener as the badge strip leaves it', () => {
		const banner = new Map([
			['D', '^'],
			['KIND', 'login']
		]);
		expect(renderConfig('banner motd !NOTE: x\nbanner exec {{ D }}\ntext', banner, ios)).toEqual({
			config: 'banner motd\nbanner exec ^\ntext',
			warnings: [
				{
					line: 1,
					message: 'Banner delimiter `^` never closes; every line after it is banner text'
				}
			]
		});
		const eos = compileSyntax(dialects.eos, { ...defaultOutputSettings, stripComments: false });
		expect(renderConfig('banner {{ KIND }} !NOTE: x\n  Hi ! there\nEOF', banner, eos).config).toBe(
			'banner login\n  Hi ! there\nEOF'
		);
	});

	it('checks the length of a Junos description', () => {
		const junos = compileSyntax(dialects.junos, defaultOutputSettings);
		const warnings = (template: string) => renderConfig(template, new Map(), junos).warnings;
		const long = [{ line: 0, message: 'Description exceeds 255 characters' }];
		expect(warnings(`set interfaces ge-0/0/0 description "${'x'.repeat(256)}"`)).toEqual(long);
		expect(warnings(`set interfaces ge-0/0/0 description ${'x'.repeat(256)}`)).toEqual(long);
		expect(warnings(`description "${'x'.repeat(256)}";`)).toEqual(long);
		expect(warnings(`description "say \\"hi\\" ${'x'.repeat(256)}";`)).toEqual(long);
		expect(warnings(`description "${'x'.repeat(256)}" ; # note`)).toEqual(long);
		expect(
			warnings(`set interfaces ge-0/0/0 description "say \\"hi\\" ${'x'.repeat(256)}" # note`)
		).toEqual(long);
		expect(warnings(`set firewall policy "allow web" description "${'x'.repeat(256)}"`)).toEqual(
			long
		);
		expect(
			warnings(`set interfaces ge-0/0/0 description description of ${'x'.repeat(250)}`)
		).toEqual(long);
		expect(warnings(`set interfaces ge-0/0/0 description "${'x'.repeat(255)}"`)).toEqual([]);
	});

	it('keeps a banner delimited by a digit open past its values', () => {
		const site = new Map([['SITE', 'Lab']]);
		const template = 'banner motd 0\nWelcome to {{ SITE }}\n  text ! kept\n0\nend ! cut';
		expect(renderConfig(template, site, ios).config).toBe(
			'banner motd 0\nWelcome to Lab\n  text ! kept\n0\nend'
		);
	});

	it('reads a value where a command takes a number as that number', () => {
		const numbers = new Map([['N', '10']]);
		const template = [
			'access-list {{ N }} remark Jump hosts ! kept',
			' {{ N }} remark Jump hosts ! kept',
			'standby {{ N }} authentication text a !b',
			'vrrp {{ N }} authentication text a !b',
			'{{ N }} permit any ! cut'
		].join('\n');
		expect(renderConfig(template, numbers, ios).config).toBe(
			[
				'access-list 10 remark Jump hosts ! kept',
				'10 remark Jump hosts ! kept',
				'standby 10 authentication text a !b',
				'vrrp 10 authentication text a !b',
				'10 permit any'
			].join('\n')
		);
	});

	it('leaves values, unfilled fields and trimmed whitespace out of paste warnings', () => {
		const filled = new Map([
			['PORT', 'Gi1/0/1\t'],
			['NOTE', '{{ x }} ! y']
		]);
		const template = 'interface {{ PORT }}\ndescription {{ NOTE }}\nlogging host {{ LOG_HOST }}';

		expect(renderConfig(template, filled, ios).warnings).toEqual([]);
	});

	it('warns about an expression that can never be filled', () => {
		const template =
			'logging host {{ LOG HOST }} {{ [NOPE, b c] }}\nbanner motd ^\n{{ a b }}\n^\nx ! {{ c d }}';
		expect(renderConfig(template, values, ios).warnings).toEqual([
			{ line: 0, message: 'Unrendered template syntax; the device will reject it' },
			{ line: 2, message: 'Unrendered template syntax; the device will reject it' }
		]);
	});
});
