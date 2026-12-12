import { describe, expect, it } from 'vitest';
import {
	buildFields,
	fieldError,
	fieldTypes,
	readVarsFile,
	withTemplateFields,
	type FieldRules
} from './fields.ts';
import { parseVarsFile } from './vars.ts';

const rules = (overrides: Partial<FieldRules>): FieldRules => ({
	type: null,
	range: null,
	regex: null,
	error: null,
	choices: null,
	...overrides
});

describe('fieldTypes', () => {
	it('accepts IPv4 addresses without leading zeros', () => {
		const { test } = fieldTypes.ipv4;

		expect(test('10.0.0.1')).toBe(true);
		expect(test('255.255.255.255')).toBe(true);
		expect(test('10.0.0.01')).toBe(false);
		expect(test('256.0.0.1')).toBe(false);
		expect(test('10.0.0')).toBe(false);
	});

	it('tells subnet masks from wildcard masks', () => {
		expect(fieldTypes.mask.test('255.255.255.0')).toBe(true);
		expect(fieldTypes.mask.test('0.0.0.255')).toBe(false);
		expect(fieldTypes.wildcard.test('0.0.0.255')).toBe(true);
		expect(fieldTypes.wildcard.test('255.255.255.0')).toBe(false);
		expect(fieldTypes.mask.test('255.0.255.0')).toBe(false);
	});

	it('accepts the all-zeros and all-ones masks', () => {
		for (const type of ['mask', 'wildcard'] as const) {
			expect(fieldTypes[type].test('0.0.0.0')).toBe(true);
			expect(fieldTypes[type].test('255.255.255.255')).toBe(true);
		}
	});

	it('limits VLANs to 1-4094 and hostnames to 63 characters', () => {
		expect(fieldTypes.vlan.test('4094')).toBe(true);
		expect(fieldTypes.vlan.test('4095')).toBe(false);
		expect(fieldTypes.vlan.test('0')).toBe(false);
		expect(fieldTypes.hostname.test(`s${'w'.repeat(62)}`)).toBe(true);
		expect(fieldTypes.hostname.test(`s${'w'.repeat(63)}`)).toBe(false);
		expect(fieldTypes.hostname.test('sw-')).toBe(false);
	});
});

describe('fieldError', () => {
	it('passes blank values and dropdowns', () => {
		expect(fieldError('  ', rules({ type: 'int' }))).toBeNull();
		expect(fieldError('x', rules({ type: 'int', choices: ['a', 'b'] }))).toBeNull();
	});

	it('names the range a number or VLAN must be in', () => {
		expect(fieldError('x', rules({ type: 'int' }))).toBe('Enter a whole number');
		expect(fieldError('5', rules({ type: 'int', range: [10, 20] }))).toBe(
			'Enter a number from 10 to 20'
		);
		expect(fieldError('5000', rules({ type: 'vlan' }))).toBe('Enter a VLAN from 1 to 4094');
		expect(fieldError('5', rules({ type: 'vlan', range: [10, 20] }))).toBe(
			'Enter a VLAN from 10 to 20'
		);
	});

	it('checks the regex last and prefers the custom error', () => {
		expect(fieldError(' 12 ', rules({ regex: /^\d{2}$/ }))).toBeNull();
		expect(fieldError('123', rules({ regex: /^\d{2}$/ }))).toBe('Invalid format');
		expect(fieldError('x', rules({ type: 'ipv4', error: 'Use the management IP' }))).toBe(
			'Use the management IP'
		);
	});
});

const build = (text: string) => buildFields(parseVarsFile(text));

describe('buildFields', () => {
	it('builds each field from its settings', () => {
		const { fields, issues } = build(
			[
				'[MGMT_VLAN]',
				'description = Management VLAN',
				'placeholder = 10',
				'type = vlan',
				'range = 2-1000',
				'category = Management',
				'requires = [MGMT_IP, MGMT_MASK]',
				'error = Use a VLAN from 2 to 1000',
				'[MGMT_IP]',
				'[MGMT_MASK]'
			].join('\n')
		);

		expect(issues).toEqual([]);
		expect(fields.get('MGMT_VLAN')).toEqual({
			name: 'MGMT_VLAN',
			category: 'Management',
			description: 'Management VLAN',
			placeholder: '10',
			default: '',
			required: true,
			group: null,
			requires: ['MGMT_IP', 'MGMT_MASK'],
			secret: false,
			type: 'vlan',
			range: [2, 1000],
			regex: null,
			error: 'Use a VLAN from 2 to 1000',
			choices: null
		});
	});

	it('makes group members optional and keeps secrets out of dropdowns', () => {
		const { fields } = build(
			'[A]\ngroup = dns\nsecret = true\n[B]\ngroup = dns\nrequired = true\n[C]\nchoices = [x, y]\nsecret = true\nrequires = D\n'
		);

		expect(fields.get('A')).toMatchObject({ required: false, secret: true });
		expect(fields.get('B')).toMatchObject({ required: true });
		expect(fields.get('C')).toMatchObject({ secret: false, choices: ['x', 'y'], requires: ['D'] });
	});

	it('keeps a field secret when its choices cannot be read', () => {
		const { fields, issues } = build('[A]\nchoices = x, y\nsecret = true\n');

		expect(fields.get('A')).toMatchObject({ secret: true, choices: null });
		expect(issues.map(({ line, severity }) => [line, severity])).toEqual([[2, 'error']]);
	});

	it('reports settings it cannot use', () => {
		const { fields, issues } = build('[A]\ntype = ip\nrange = 10-2\nregex = [\nchoices = x, y\n');

		expect(fields.get('A')).toMatchObject({ type: null, range: null, regex: null, choices: null });
		expect(issues.map(({ line, severity }) => [line, severity])).toEqual([
			[2, 'warning'],
			[3, 'error'],
			[4, 'error'],
			[5, 'error']
		]);
		expect(issues[0]?.message).toBe(
			"Unknown type `ip` for 'A' (use `int`, `ipv4`, `mask`, `wildcard`, `vlan` or `hostname`)"
		);
	});

	it('checks a regex is anchored at both ends', () => {
		const anchored = (regex: string) => build(`[A]\nregex = '${regex}'\n`).issues.length === 0;

		expect(anchored('^\\d+$')).toBe(true);
		expect(anchored('(?:^\\d+$)')).toBe(true);
		expect(anchored('^\\d+')).toBe(false);
		expect(anchored('^\\d+\\$')).toBe(false);
		expect(anchored('(^a)|(b$)')).toBe(false);
	});

	it('reads a named or flagged group and every alternative for the anchors', () => {
		const anchored = (regex: string) => build(`[A]\nregex = '${regex}'\n`).issues.length === 0;

		expect(anchored('(?<digits>^\\d+$)')).toBe(true);
		expect(anchored('(?i:^ab$)')).toBe(true);
		expect(anchored('^a$|^b$|(^c$)')).toBe(true);
		expect(anchored('^a\\\\$')).toBe(true);
		expect(anchored('^a|b$')).toBe(false);
		expect(anchored('(^a$|b)')).toBe(false);
		expect(anchored('^a$|')).toBe(false);
		expect(anchored('^[|]$|^a\\|b$')).toBe(true);
		expect(anchored('(?=^a$)')).toBe(false);
	});

	it('cuts a range to the bounds of its type', () => {
		const { fields, issues } = build(
			'[A]\ntype = vlan\nrange = 2-5000\n[B]\ntype = vlan\nrange = 5000-6000\n[C]\ntype = int\nrange = 0-5000\n'
		);
		const a = fields.get('A');

		expect(a?.range).toEqual([2, 4094]);
		expect(a && fieldError('4500', a)).toBe('Enter a VLAN from 2 to 4094');
		expect(fields.get('B')?.range).toBeNull();
		expect(fields.get('C')?.range).toEqual([0, 5000]);
		expect(issues.map(({ line, message }) => [line, message])).toEqual([
			[3, "`range` for 'A' goes past vlan 1-4094, so it is cut to 2-4094"],
			[6, "`range` for 'B' is outside vlan 1-4094, so it is ignored"]
		]);
	});

	it('ignores empty choices, so the field can be filled', () => {
		const { fields, issues } = build('[A]\nchoices = []\ntype = int\nsecret = true\n');

		expect(fields.get('A')).toMatchObject({ choices: null, type: 'int', secret: true });
		expect(issues.map(({ message }) => message)).toEqual([
			"`choices` for 'A' is empty, so it is ignored"
		]);
	});

	it('gives no field to an invalid name, since no template can use it', () => {
		const { fields, issues } = readVarsFile(
			'[10G_UPLINK]\ntype = vlan\ndefault = 5000\n[bad name]\n[A]\n'
		);
		expect([...fields.keys()]).toEqual(['A']);
		expect(issues.map(({ line }) => line)).toEqual([1, 3, 4]);
	});

	it('skips a definition that a repeated name replaces', () => {
		expect(build('[A]\ntype = ip\n[A]\ntype = int\n').issues).toEqual([]);
	});

	it('checks a default against its own rules', () => {
		const messages = (text: string) => build(text).issues.map(({ message }) => message);

		expect(messages('[A]\ntype = int\nrange = 1-9\ndefault = 10\n')).toEqual([
			"`default` for 'A' is outside its `range`"
		]);
		expect(messages('[A]\nchoices = [x, y]\ndefault = z\n')).toEqual([
			"`default` for 'A' is not one of its `choices`"
		]);
		expect(messages("[A]\nregex = '^a$'\ndefault = b\n")).toEqual([
			"`default` for 'A' fails its own `regex`"
		]);
	});

	it('checks a default without its outer spaces, as the form checks a value', () => {
		const messages = (text: string) => build(text).issues.map(({ message }) => message);

		expect(messages('[A]\ntype = int\nrange = 1-20\nregex = ^\\d+$\ndefault = " 10 "\n')).toEqual(
			[]
		);
		expect(messages('[A]\ntype = int\ndefault = "  "\n')).toEqual([]);
		expect(messages('[A]\nchoices = [x, y]\ndefault = " x "\n')).toEqual([
			"`default` for 'A' is not one of its `choices`"
		]);
	});
});

describe('readVarsFile', () => {
	it('warns about returning categories, lone group members and unknown requires', () => {
		const { issues } = readVarsFile(
			'[A]\ncategory = One\n[B]\ncategory = Two\n[C]\n[D]\ncategory = One\ngroup = g\nrequires = [D, E]\n'
		);

		expect(issues.map(({ line, message }) => [line, message])).toEqual([
			[7, "Category 'One' returns after 'Two', so the form shows its heading twice"],
			[8, "Group 'g' has only one member"],
			[9, "`requires` for 'D' names itself"],
			[9, "`requires` for 'D' names 'E', which this file doesn't define"]
		]);
	});

	it('judges categories and groups by the definitions a repeated name leaves', () => {
		const { issues } = readVarsFile(
			'[A]\ncategory = One\ngroup = g\n[B]\ncategory = Two\n[A]\ncategory = One\n[C]\ngroup = g\n'
		);

		expect(issues.map(({ line, message }) => [line, message])).toEqual([
			[6, "Duplicate variable name: 'A'"],
			[9, "Group 'g' has only one member"]
		]);
	});

	it('lists file and field issues together in line order', () => {
		const { issues } = readVarsFile('[A]\ntype = ip\nlabel = x\n[B]\n[B]\n');

		expect(issues.map(({ line }) => line)).toEqual([2, 3, 5]);
	});
});

describe('withTemplateFields', () => {
	it('adds optional fields for the variables a vars file leaves out', () => {
		const { fields } = readVarsFile('[HOST]\ntype = hostname\n[UNUSED]\n');
		const form = withTemplateFields(fields, '{{ VLAN }} {{ HOST }}');

		expect([...form.keys()]).toEqual(['HOST', 'UNUSED', 'VLAN']);
		expect(form.get('HOST')).toBe(fields.get('HOST'));
		expect(form.get('VLAN')).toMatchObject({
			category: 'Auto-detected',
			description: 'Found in template but not in vars file',
			required: false
		});
	});

	it('lists detected fields in order of first use, conditions included', () => {
		const form = withTemplateFields(new Map(), '{{ HOST }}{% if B %}{{ A }}{% endif %}{% if C %}');

		expect([...form.keys()]).toEqual(['HOST', 'B', 'A', 'C']);
	});

	it('detects no field from a name that starts with a digit', () => {
		const template = '{{ 2 }}{{ HOST }}{% if 1A %}{{ 10G_UPLINK }}';

		expect([...withTemplateFields(new Map(), template).keys()]).toEqual(['HOST']);
	});

	it('makes every variable a required field without a vars file', () => {
		const form = withTemplateFields(new Map(), '{% if B %}{{ A }}{% endif %}');

		expect(
			[...form.values()].map(({ name, category, required }) => [name, category, required])
		).toEqual([
			['B', '', true],
			['A', '', true]
		]);
	});
});
