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
		expect(renderConfig(template, values, ios)).toBe('hostname SW-01\nend');
	});

	it('never reads a value as a comment or badge', () => {
		expect(renderConfig('username admin secret {{ SECRET }}', values, ios)).toBe(
			'username admin secret P@ss!NOTE:1 ! x'
		);
	});

	it('leaves a placeholder for an unfilled value', () => {
		expect(renderConfig('ntp server {{ NTP | trim }}\nx {{ not a var }}', values, ios)).toBe(
			'ntp server {{ NTP }}\nx {{ not a var }}'
		);
	});
});
