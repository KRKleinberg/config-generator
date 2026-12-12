import { describe, expect, it } from 'vitest';
import { inlineList, parseVarsFile } from './vars.ts';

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

	it('keeps # and commas inside a quoted list item', () => {
		const { entries, issues } = parseVarsFile(
			'[A]\nchoices = ["Gi1/0/1 # uplink", \'a, b\', c] # note\nregex = [\'"]x # note\n'
		);
		const settings = entries.get('A')?.settings;
		expect(issues).toEqual([]);
		expect(inlineList(settings?.get('choices')?.value ?? '')).toEqual([
			'Gi1/0/1 # uplink',
			'a, b',
			'c'
		]);
		expect(settings?.get('regex')?.value).toBe('[\'"]x');
	});

	it('keeps quotes of the same kind inside a quoted item', () => {
		const { entries, issues } = parseVarsFile(
			'[A]\nchoices = ["19" rack # top", "a" "b", "c\', d]\nrequires = [\'B", "C" d, "E"]\n'
		);
		const settings = entries.get('A')?.settings;
		expect(inlineList(settings?.get('choices')?.value ?? '')).toEqual([
			'19" rack # top',
			'a" "b',
			'"c\'',
			'd'
		]);
		expect(inlineList(settings?.get('requires')?.value ?? '')).toEqual(['\'B"', '"C" d', 'E']);
		expect(issues).toEqual([
			{ line: 2, severity: 'warning', message: "Unbalanced quotes in `choices` for 'A'" },
			{ line: 3, severity: 'warning', message: "Unbalanced quotes in `requires` for 'A'" }
		]);
	});

	it('reads a quote that does not end its list item as text', () => {
		const { entries, issues } = parseVarsFile(
			'[A]\nchoices = [\'90s, \'til] # note\nrequires = [B, "C] # x\n[B]\nchoices = ["a", "b"]#x\n'
		);
		const settings = entries.get('A')?.settings;
		expect(inlineList(settings?.get('choices')?.value ?? '')).toEqual(["'90s", "'til"]);
		expect(inlineList(settings?.get('requires')?.value ?? '')).toEqual(['B', '"C']);
		expect(issues).toEqual([
			{ line: 3, severity: 'warning', message: "Unbalanced quotes in `requires` for 'A'" }
		]);
	});

	it('warns when a comment cuts a quoted phrase short', () => {
		const { entries, issues } = parseVarsFile(
			'[A]\ndescription = say "a # b" here\nplaceholder = 24" rack # note\nerror = Don\'t # it\'s\n' +
				"default = 'Don't # it'\n" +
				'regex = ^[^"]+$ # no "quotes"\ncategory = 12" monitor # 24" rack\n' +
				"group = the '90s # the '80s\nchoices = [say 'don't # x' now, b]\n"
		);
		expect(entries.get('A')?.settings.get('description')?.value).toBe('say "a');
		expect(issues).toEqual([
			{
				line: 2,
				severity: 'warning',
				message:
					"Comment starts inside quotes in `description` for 'A'; quote the whole value to keep the #"
			},
			{ line: 5, severity: 'warning', message: "Unbalanced quotes in `default` for 'A'" },
			{
				line: 9,
				severity: 'warning',
				message:
					"Comment starts inside quotes in `choices` for 'A'; quote the whole item to keep the #"
			}
		]);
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

	it('warns about a name that starts with a digit, - or ., which no template can use', () => {
		expect(
			parseVarsFile('[10G_UPLINK]\n[-x]\n[.5]\n[_B]\n').issues.map(({ message }) => message)
		).toEqual([
			"Invalid variable name '10G_UPLINK' (must start with a letter or `_`)",
			"Invalid variable name '-x' (must start with a letter or `_`)",
			"Invalid variable name '.5' (must start with a letter or `_`)"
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

	it('reads names that every object has, such as __proto__, like any other', () => {
		const { entries, issues } = parseVarsFile('[__proto__]\ndefault = 1\n[constructor]\n');

		expect(issues).toEqual([]);
		expect([...entries.keys()]).toEqual(['__proto__', 'constructor']);
		expect(entries.get('__proto__')?.settings.get('default')?.value).toBe('1');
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
