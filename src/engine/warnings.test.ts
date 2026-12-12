import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';
import { compileSyntax, defaultOutputSettings } from './syntax.ts';
import { restoreTokens, token } from './tokens.ts';
import { pasteWarnings } from './warnings.ts';

const ios = compileSyntax(dialects.ios, defaultOutputSettings);

function warnings(text: string): string[] {
	return pasteWarnings(ios, text, (tokenized) => tokenized, new Set()).map(
		({ line, message }) => `${String(line)}: ${message}`
	);
}

describe('pasteWarnings', () => {
	it('names each risky character once per line', () => {
		expect(warnings('description a?b?\tc\u{A0}d\u{E9}')).toEqual([
			'0: Contains `?` (CLI help character, unless escaped with Ctrl-V)',
			'0: Contains Tab (terminal completion, unless escaped with Ctrl-V)',
			'0: Contains Non-breaking space',
			'0: Contains Non-ASCII character `\u{E9}`'
		]);
	});

	it('skips stripped indentation, comments and characters escaped with Ctrl-V', () => {
		expect(warnings('\tinterface Gi1\n! why?\nno shutdown ! why?\nhelp \u{16}?')).toEqual([]);
	});

	it('flags template syntax left in the config', () => {
		expect(warnings('a {% elif B %}\nb }}')).toEqual([
			'0: Unrendered template syntax; the device will reject it',
			'1: Unrendered template syntax; the device will reject it'
		]);
	});

	it('flags each expression sent as written', () => {
		const unrendered = new Set([token(0), token(2)]);
		const text = `logging host ${token(0)} ${token(1)}\nx ! ${token(2)}`;
		const restore = (tokenized: string) =>
			restoreTokens(tokenized, ['{{ A B }}', 'x', '{{ c d }}']);
		expect(pasteWarnings(ios, text, restore, unrendered)).toEqual([
			{ line: 0, message: 'Unrendered template syntax; the device will reject it' }
		]);
	});

	it('flags a description longer than the platform allows', () => {
		expect(warnings(`description ${'x'.repeat(240)}\ndescription ${'x'.repeat(241)}`)).toEqual([
			'1: Description exceeds 240 characters'
		]);
	});

	it('flags a banner that never closes', () => {
		expect(warnings('banner motd ^\ntext\n^\nend')).toEqual([]);
		expect(warnings('banner motd ^\ntext\nend')).toEqual([
			'0: Banner delimiter `^` never closes; every line after it is banner text'
		]);
	});
});
