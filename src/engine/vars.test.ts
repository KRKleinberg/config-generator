import { describe, expect, it } from 'vitest';
import { parseVarsFile } from './vars.ts';

const description = (text: string): string | undefined =>
	parseVarsFile(`[A]\ndescription = ${text}\n`).entries.get('A')?.settings.get('description')
		?.value;

describe('parseVarsFile', () => {
	it('reads each variable with its settings and their lines', () => {
		const { entries, issues } = parseVarsFile(
			'# Access switch\n[HOSTNAME]\n  type = hostname\r\n\ncategory=Identity\n[MGMT_VLAN]\n'
		);

		expect(issues).toEqual([]);
		expect([...entries.values()]).toEqual([
			{
				name: 'HOSTNAME',
				line: 2,
				settings: new Map([
					['type', { value: 'hostname', line: 3 }],
					['category', { value: 'Identity', line: 5 }]
				])
			},
			{ name: 'MGMT_VLAN', line: 6, settings: new Map() }
		]);
	});

	it('strips comments and the quotes around a value', () => {
		expect(description('"Port #1" # uplink')).toBe('Port #1');
		expect(description("'^#\\d+$'")).toBe('^#\\d+$');
		expect(description('Port "#1" uplink # note')).toBe('Port "#1" uplink');
		expect(description("Don't # note")).toBe("Don't");
	});

	it('starts a comment only at a # after a space or tab', () => {
		expect(description('^#\\d+$')).toBe('^#\\d+$');
		expect(description('Port#1\t# note')).toBe('Port#1');
	});

	it('treats quotes inside a value as text', () => {
		expect(description("Installed in '26 # note")).toBe("Installed in '26");
		expect(description("Users' VLAN # note")).toBe("Users' VLAN");
		expect(description('24" rack # note')).toBe('24" rack');
	});

	it('reports lines it cannot read', () => {
		expect(parseVarsFile('type = int\n[A]\nlabel = x\nA: x\n').issues).toEqual([
			{ line: 1, severity: 'error', message: '`type` appears before any `[VAR_NAME]` header' },
			{ line: 3, severity: 'error', message: 'Unrecognized key `label`' },
			{ line: 4, severity: 'error', message: 'Unrecognized syntax' }
		]);
	});

	it('warns about names, repeated keys and unbalanced quotes', () => {
		expect(parseVarsFile('[bad name]\n[A]\ntype = int\ntype = vlan\nerror = "x\n').issues).toEqual([
			{
				line: 1,
				severity: 'warning',
				message: "Invalid variable name 'bad name' (only letters, digits, `_`, `.`, `-`)"
			},
			{ line: 4, severity: 'warning', message: "Duplicate key `type` for 'A'" },
			{ line: 5, severity: 'warning', message: "Unbalanced quotes in `error` for 'A'" }
		]);
	});

	it('reads a header to its last bracket, trimmed', () => {
		const { entries, issues } = parseVarsFile('  [  A.b-c  ]  \n[a]b]\n[ ]\n[]\n');
		expect([...entries.keys()]).toEqual(['A.b-c', 'a]b', ' ']);
		expect(issues.map(({ line, severity }) => [line, severity])).toEqual([
			[2, 'warning'],
			[3, 'warning'],
			[4, 'error']
		]);
	});

	it('lets line breaks pad a header name but not split it', () => {
		const { entries, issues } = parseVarsFile('[\rA\u2028]\n[ \r ]\n[a\rb]\n[\u2029]\n');
		expect([...entries.keys()]).toEqual(['A', ' ']);
		expect(issues.map(({ line, message }) => [line, message])).toEqual([
			[2, "Invalid variable name ' ' (only letters, digits, `_`, `.`, `-`)"],
			[3, 'Unrecognized syntax'],
			[4, 'Unrecognized syntax']
		]);
	});

	it('reads a long unclosed header quickly', () => {
		const started = performance.now();
		const { entries, issues } = parseVarsFile(`[${' '.repeat(4000)}x\n`);
		expect(performance.now() - started).toBeLessThan(100);
		expect(entries.size).toBe(0);
		expect(issues).toEqual([{ line: 1, severity: 'error', message: 'Unrecognized syntax' }]);
	});

	it('lets a repeated variable replace the first one in its place', () => {
		const { entries, issues } = parseVarsFile('[A]\ntype = int\n[B]\n[A]\ndefault = 1\n');

		expect(issues).toEqual([
			{ line: 4, severity: 'error', message: "Duplicate variable name: 'A'" }
		]);
		expect([...entries.keys()]).toEqual(['A', 'B']);
		expect(entries.get('A')).toEqual({
			name: 'A',
			line: 4,
			settings: new Map([['default', { value: '1', line: 5 }]])
		});
	});
});
