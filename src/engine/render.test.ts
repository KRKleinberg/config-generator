import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { renderConfig } from './render.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';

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
	});

	it('leaves values, unfilled expressions and trimmed whitespace out of paste warnings', () => {
		const filled = new Map([
			['PORT', 'Gi1/0/1\t'],
			['NOTE', '{{ x }} ! y']
		]);
		const template = 'interface {{ PORT }}\ndescription {{ NOTE }}\nlogging host {{ LOG HOST }}';

		expect(renderConfig(template, filled, ios).warnings).toEqual([]);
	});
});
