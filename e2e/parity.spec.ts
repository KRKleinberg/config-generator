import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { templateIssues } from '../src/engine/checks.ts';
import {
	detectDialect as detectPlatform,
	dialects,
	type DialectId
} from '../src/engine/dialect.ts';
import * as engine from '../src/engine/expression.ts';
import {
	fieldError as engineFieldError,
	fieldTypes,
	readVarsFile,
	withTemplateFields,
	type Field,
	type FieldTypeId
} from '../src/engine/fields.ts';
import * as output from '../src/engine/output.ts';
import { renderConfig } from '../src/engine/render.ts';
import * as sections from '../src/engine/sections.ts';
import { readSessionV1 } from '../src/engine/session.ts';
import * as syntax from '../src/engine/syntax.ts';
import { resolveConditionals, stripComments } from '../src/engine/template.ts';
import { normalizeLineEndings } from '../src/engine/text.ts';
import { parseVarsFile } from '../src/engine/vars.ts';

// Globals of the legacy config-generator.html, reachable in page.evaluate.
declare function evaluateExpression(content: string): { text: string; filled: boolean };
declare function exprReferencesVars(content: string): string[];
declare function simplifyExpression(expr: string): string;
declare function rawWithIssues(template: string): {
	raw: string;
	issues: { line: number; message: string }[];
};
declare function processConditionals(template: string, values: Record<string, string>): string;
declare function stripTemplateComments(text: string): string;
declare function toInternalEOL(text: string): string;
declare function applyDialect(name: string): void;
declare function cleanOutputLines(text: string): string;
declare function cleanFormatting(text: string): string;
declare function markerLeader(text: string): string;
declare function scanTemplateForErrors(text: string): string[];
declare function detectDialect(text: string): string | null;
declare const FIELD_TYPES: Record<string, { test: (value: string) => boolean }>;
declare function fieldError(
	value: string,
	config: {
		type: string | null;
		range: number[] | null;
		compiledRegex: RegExp | null;
		error: string | null;
		choices: string[] | null;
	}
): string;
declare function parseINI(text: string, errors: string[]): Record<string, Record<string, unknown>>;
declare function refreshGenericLeader(text: string): void;
declare function canonicalizeMarkers(text: string): string;
declare function parseSections(
	text: string
): { name: string | null; isImportant: boolean; body: string }[];
declare function containsSectionMarker(text: string): boolean;
interface LegacyRecord {
	id: number;
	name: string | null;
	isImportant: boolean;
	baselineBody: string | null;
	override: string | null;
}
declare function deriveRecordsFromTemplate(text: string): LegacyRecord[];
declare function assembleFromRecords(records: LegacyRecord[]): string;
declare function disassembleFullEdit(
	prior: LegacyRecord[],
	text: string,
	trimTolerant: boolean
): LegacyRecord[];
declare function commitSectionEdit(id: number): void;
declare function resetSectionEdit(id: number): void;
declare function getNamedRecords(records: LegacyRecord[]): {
	id: number;
	name: string;
	isImportant: boolean;
	displayBody: string;
	isEdited: boolean;
	isPreamble?: boolean;
}[];
declare function autoDetectVars(): void;
declare global {
	// Legacy state the detection test sets before it calls autoDetectVars.
	let templateSource: string | null;
	let originalTemplateSource: string | null;
	let sectionRecords: LegacyRecord[];
	let varsFromFile: Record<string, Record<string, unknown>>;
	let variableDefs: Record<string, Record<string, unknown>>;
}
declare const COMMENT: string;
declare const STRIPS_COMMENTS: boolean;
declare const STRIPS_INDENT: boolean;
declare const FREEFORM_CMD_RE: RegExp;
declare const SECTION_RE: RegExp;
declare const COMMENT_LINE_RE: RegExp;
declare const BARE_COMMENT_RE: RegExp;
declare const CLEAN_BADGE_RE: RegExp;
declare const formValues: Record<string, string>;
declare const DIALECTS: Record<string, unknown>;
declare const DIALECT: unknown;
declare const templateFileName: string;
declare const varsFileName: string;
declare function validateSessionV1(session: unknown): string | null;
declare function processSessionFile(file: File): void;

const legacy = pathToFileURL(path.resolve(import.meta.dirname, '../config-generator.html')).href;

const values: Record<string, string> = {
	HOST: 'sw-01',
	MIXED: '  Core Uplink  ',
	BLANK: '   ',
	EMPTY: '',
	A: 'a',
	B: 'b',
	C: '',
	BANG: 'P@ss!NOTE:1 ! x',
	PIPE: 'x|y'
};

// join without an argument, escapes and }} in quoted arguments differ on purpose (see
// golden/ios-filter-args), and so does a name that starts with a digit (see expression.test.ts).
const expressions = [
	'HOST',
	' HOST ',
	'MISSING',
	'BLANK',
	'EMPTY',
	'HOST | upper',
	'MIXED | trim | upper',
	'MIXED | lower',
	'MISSING | default("n/a")',
	"MISSING | default('')",
	'BLANK | default',
	'HOST | default("x")',
	'[A, B, C]',
	'[A, B, C] | join(";")',
	"[A, B] | join(' | ')",
	'[C, MISSING] | default("none")',
	'[C] | join',
	'[A, B] | upper | join("-")',
	'HOST | uppr',
	'HOST | join(",")',
	'HOST | upper(',
	'BANG',
	'PIPE',
	'HOST || upper',
	'[A, [B]] | join',
	'not a var',
	'a.b-c'
];

const templates = [
	'{% if A %}\nx\n{% endif %}\ny\n',
	'{% if C %}\nx\n{% endif %}\ny\n',
	'a\n{% if C %}\nx\n{% endif %}\nb\n',
	'{% if BLANK %}\nx\n{% endif %}\n',
	'{% if MISSING %}\nx\n{% endif %}\n',
	'{% if not C %}\nx\n{% endif %}\n',
	'{%if A%}\nx\n{%endif%}\n',
	'{%   if   not   A   %}\nx\n{%   endif   %}\n',
	'{% if A %}\nx\n{% else %}\ny\n{% endif %}\n',
	'{% if C %}\nx\n{% else %}\ny\n{% endif %}\nz',
	'{% if A %}\nouter\n  {% if C %}\n  inner\n  {% else %}\n  other\n  {% endif %}\n{% endif %}\nend\n',
	'  {% if A %} {% if not C %}\nboth\n  {% endif %}  {% endif %}  \nend\n',
	'hostname {% if A %}a{% else %}b{% endif %}-x\n',
	'x{% if C %} y{% endif %}\nz\n',
	'{% if C %}y{% endif %} rest\n',
	'a {% if A %}\nb\n{% endif %} c\n',
	'{% if A %}\n{% else %}\nno\n{% endif %}\nend\n',
	'a\n{% if A %}\n{% else %}\nno\n{% endif %}\nb\n',
	'{% if A %}\n\n{% endif %}\nend\n',
	'{% if A %}\nx\n\n{% else %}\n\ny\n{% endif %}\n',
	'x\n{% if A %}\ny\n{% endif %}',
	'{% if C %}a{% else %}b{% endif %}',
	'{% if A %}{% endif %}\nx\n',
	'{% if a.b-c %}\nx\n{% endif %}\n',
	'{% if A\n%}\nx\n{% endif %}\n',
	'{% if HOST %}\nhostname {{ HOST }}\n{% endif %}\n',
	'{% if A and B %}\nx\n{% endif %}\n',
	"{% if A == 'a' %}\nx\n{% endif %}\n",
	'{%- if A -%}\nx\n{%- endif -%}\n',
	'{% if C %}\nx\n{% elif A %}\ny\n{% endif %}\n',
	'{% if A %}\nx\n',
	'x\n{% endif %}\ny\n',
	'{# whole #}\nx {# inline #}y\n  {# a #} {# b #}  \n{#\nmulti\n#}\nz\n',
	'x {# open\ny\n',
	'{% if C %}\n{# {% endif %} #}\nx\n{% endif %}\ny\n',
	'{% if A %}\n{# note #}\nx\n{% endif %}\n',
	'{% if A %}'.repeat(20) + 'x' + '{% endif %}'.repeat(20)
];

test('expressions evaluate as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.values);
			return input.expressions.map((content) => ({
				...evaluateExpression(content),
				vars: exprReferencesVars(content),
				simplified: simplifyExpression(content.trim())
			}));
		},
		{ values, expressions }
	);

	const map = new Map(Object.entries(values));
	const actual = expressions.map((content) => ({
		...engine.evaluateExpression(content, map),
		vars: engine.expressionVariables(content),
		simplified: engine.simplifyExpression(content)
	}));

	expect(actual).toEqual(expected);
});

// Both tools read a template with \n line breaks only, so the template lists below hold no \r.
const lineBreaks = [
	'a\r\nb',
	'a\rb',
	'a\n\rb',
	'a\r\r\nb',
	'\r\n\r\n',
	'{% if A %}\r\nx\r\n{% endif %}\r\n'
];

test('line breaks are read as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(texts) => texts.map((text) => toInternalEOL(text)),
		lineBreaks
	);

	expect(lineBreaks.map((text) => normalizeLineEndings(text))).toEqual(expected);
});

test('conditionals and comments resolve as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.values);
			return input.templates.map((text) =>
				processConditionals(stripTemplateComments(text), formValues)
			);
		},
		{ values, templates }
	);

	const map = new Map(Object.entries(values));
	const actual = templates.map((text) => resolveConditionals(stripComments(text), map));

	expect(actual).toEqual(expected);
});

const setups: [DialectId, syntax.Leader | null][] = [
	['ios', null],
	['nxos', null],
	['eos', null],
	['junos', null],
	['generic', '!'],
	['generic', '#']
];

// IOS keywords take any run of whitespace before their argument, and a key chain isn't free-form,
// on purpose; see dialect.test.ts.
const legacyFreeform = (freeform: RegExp): string =>
	String(freeform)
		.replace(
			String.raw`key\s+(?!chain\s)|enable\s+|username\s+`,
			String.raw`key\s|enable\s|username\s`
		)
		.replace(String.raw`user\s+)`, String.raw`user\s)`)
		.replace(String.raw`server-private\s+`, String.raw`server-private\s`);

test('dialect syntax compiles as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) =>
			input.map(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return [
					COMMENT,
					STRIPS_COMMENTS,
					STRIPS_INDENT,
					String(FREEFORM_CMD_RE),
					String(SECTION_RE),
					String(COMMENT_LINE_RE),
					String(BARE_COMMENT_RE),
					CLEAN_BADGE_RE.source,
					CLEAN_BADGE_RE.flags.replace('g', '')
				];
			}),
		setups
	);

	const actual = setups.map(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return [
			compiled.comment,
			compiled.stripsComments,
			compiled.stripsIndent,
			legacyFreeform(compiled.freeform),
			String(compiled.section),
			String(compiled.commentLine),
			String(compiled.bareComment),
			compiled.badge.source,
			compiled.badge.flags.replace('g', '')
		];
	});

	expect(actual).toEqual(expected);
});

const leaderTemplates = [
	'',
	'hostname sw-01',
	'!!! A\n### B\n### C',
	'!!! A\n!!! B\n### C',
	'!!! A\n### B',
	'!!! A\n### B\nx #TAG: 1',
	'x !TAG: 1\ny #STIG: 2\nz #CIS: 3',
	'P@ss#NOTE:1',
	'{#\n### X\n### Y\n#}\n!!! A',
	'###\n######\n!!!!!!',
	'  ### indented',
	'### Section\n#NOT-A-BADGE'
];

test('the generic leader is read as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => input.map((text) => markerLeader(text)),
		leaderTemplates
	);

	expect(leaderTemplates.map((text) => syntax.markerLeader(text))).toEqual(expected);
});

const configs = [
	'!!! Base\nhostname sw-01 ! inline note\n!\ninterface Gi1/0/1\n description Uplink ! kept\n switchport mode access   \n ! indented comment\n!!!!!!!!!!\nusername admin secret P@ss!word\n',
	'banner motd ^C\n  Authorized access only ! kept\n  ^C\nhostname x ! dropped\n',
	'  banner login #Hi there# trailing\n hostname a ! c\n',
	'banner exec $\ntext\n! still banner',
	'banner motd\nWelcome ! kept\nRead the EOF notes\nEOF\nEOF\n hostname y ! dropped\n',
	'aaa authentication banner %\nAccess %\nline vty 0 4\n',
	'### System\nset system host-name r1 # inline\n# comment\nset interfaces ge-0/0/0 description "Uplink # 1"\n#\n  #  \n',
	'\n\n  hostname z  \n\n',
	'### Part\n  keep indent # x\n#\n  ! y\n',
	'!!!\n!!!!! Important\n### Hash section\n!!!!!\n',
	' 10 remark hello ! world\naccess-list 10 remark x ! y\nsnmp-server location Room 1 ! a\n',
	'\thostname t\t! c\n\t!\n',
	'set system login message "Hi # there" # gone\n'
];

test('output lines are cleaned as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) =>
			input.setups.flatMap(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return input.configs.map((text) => [cleanOutputLines(text), cleanFormatting(text)]);
			}),
		{ setups, configs }
	);

	const actual = setups.flatMap(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return configs.map((text) => [
			output.cleanOutputLines(compiled, text),
			output.cleanFormatting(compiled, text)
		]);
	});

	expect(actual).toEqual(expected);
});

const renderValues: Record<string, string> = {
	...values,
	NOTE: '!NOTE: not a badge',
	QUOTE: 'say "hi"',
	DELIM: 'a^b',
	TAG: 'TAG: x'
};

// Intended differences from legacy are recorded in golden expected.txt files instead.
const renders = [
	'hostname {{ HOST }} !NOTE: set first\n!TODO: check\ninterface Gi1 !PORT: 1, 2\n',
	'  !TODO: whole line\n\n!A: one !B: two\nx !LOW: upper-case keyword\n',
	'x !lower: kept\nP@ss!NOTE:1\ny !A:\nz !A:   \n',
	'description {{ NOTE }}\nusername u secret {{ BANG }} !SEC: rotate\n',
	'set "a !TAG: inside" b !TAG: outside\ndescription "a !TAG:" b\nset "x" "y !Q: z" w\n',
	'description "{{ QUOTE }}" !A: b\n',
	'banner motd ^ !OPEN: x\nAuthorized !NOT: stripped\n^ !CLOSE: y\nhostname h !H: z\n',
	'banner login ^Hi !IN: x^ !OUT: y\nend\n',
	'banner login ^say "hi^ !OUT: y" z\nend\n',
	'banner exec ^\n{{ DELIM }}\n^\n',
	'banner motd\nWelcome !KEEP: me\nEOF !END: x\n hostname y !Y: z\n',
	'hostname {{ MISSING }}\nntp server {{ NTP | default("") }}\nbad {{ not a var }}\n',
	'{% if A %}\nset !IF: on\n{% else %}\nset !IF: off\n{% endif %}\n{# !C: comment #}\n',
	'!!! Section !S: x\nline {{ TAG }} !T: y\n',
	'### Junos\nset system host-name {{ HOST }} #NOTE: x\n# comment\n#A: badge only\n',
	'  indented {{ MIXED | trim }}  \n\n\n'
];

test('templates render as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.renderValues);
			return input.setups.flatMap(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return input.renders.map((template) => rawWithIssues(template).raw);
			});
		},
		{ setups, renders, renderValues }
	);

	const map = new Map(Object.entries(renderValues));
	const actual = setups.flatMap(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return renders.map((template) => renderConfig(template, map, compiled).config);
	});

	expect(actual).toEqual(expected);
});

const warningValues: Record<string, string> = {
	HOST: 'sw-01',
	TAB: 'a\tb',
	FIRST_TAB: '\tx',
	ASK: 'why?',
	ESCAPED: 'why\u{16}?',
	NBSP: 'a\u{A0}b',
	UMLAUT: 'Geb\u{E4}ude',
	CARET: 'a^b',
	EOF: 'EOF',
	LONG: 'x'.repeat(255),
	BRACES: 'a {% b }}'
};

// Trailing value whitespace differs on purpose, and an expression holding %, # or braces warns once
// where the legacy tool warns per piece; see golden/ios-paste-warnings.
const warningTemplates = [
	'hostname {{ HOST }}\ninterface Gi1/0/1\n description {{ TAB }} and {{ ASK }}\n',
	'!!! Section\n! comment? with\ttab\nsnmp-server location {{ UMLAUT }} ! why? not sent\n',
	'\tindented line\n  {{ FIRST_TAB }}\n x\t\nset {{ BRACES }}\n',
	'x {{ ESCAPED }} y\u{16}?\nz ? and ?\ndescription {{ NBSP }}\n',
	'hostname {% raw %}x\nstray }} and %} and #}\n{# open\n',
	'description {{ LONG }}\ndescription ' + 'y'.repeat(241) + '\n',
	'banner motd ^\n{{ CARET }}\n\tTabbed text\n^\nhostname a?\n',
	'banner login ^{{ CARET }}^\nend\n',
	'  banner exec #\t\nno close {{ HOST }}?\n',
	'banner motd\n{{ EOF }}\nEOF\n',
	'banner motd\ntext?\nEOF\nend?\n',
	'{% if MISSING %}\nx?\n{% endif %}\n{% elif B %}\n',
	'description {{ MISSING }}\n\n\n',
	'logging host {{ LOG HOST }}\nbanner motd ^\n{{ a b }}\n^\nx ! {{ c d }}\n'
];

test('paste warnings match the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			Object.assign(formValues, input.warningValues);
			return input.setups.flatMap(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return input.warningTemplates.map((template) =>
					rawWithIssues(template).issues.map(({ line, message }) => ({ line, message }))
				);
			});
		},
		{ setups, warningTemplates, warningValues }
	);

	const map = new Map(Object.entries(warningValues));
	const actual = setups.flatMap(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return warningTemplates.map((template) => renderConfig(template, map, compiled).warnings);
	});

	expect(actual).toEqual(expected);
});

// Filter checks and tags quoted as written are new, and 1.x names only the first unsupported tag;
// see golden/ios-template-issues, golden/ios-tag-forms and golden/ios-filter-args.
const newCheck =
	/^(?:Unsupported|Empty) filter |^Unsupported tag `(?!\{% [\w-]+ %\}`$)|^`join` without/;
const checkTemplates = [
	...templates,
	...expressions.map((content) => `hostname {{${content}}}\n`),
	'a {{ X }\n',
	'{{ A }} }}\n',
	'x {# open\n',
	'x #} y\n',
	'{# a #} {# b\n',
	'{% for v in VLANS %}\nvlan {{ v }}\n',
	'{% if A %}\n{% else %}\n{% else %}\n{% endif %}\n',
	'{% else %}\n',
	'{% endif %}\n{% if A %}\n',
	'{% if A == "x" %}\nx\n{% endif %}\n',
	'{%  if  not A %}\n{%if A%}{%endif%}\n{% endif %}\n',
	'{{ [] }}\n{{ [A, ] }}\n{{ [, ] }}\n{{ [A, b c] }}\n',
	'{{ A\n}}\n',
	'{% if A %\nx\n',
	'{% raw %}\n{{ A }}\n',
	'{# {% if A %} #}\n{{ B }}\n'
];

test('template checks match the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => input.map((text) => scanTemplateForErrors(text)),
		checkTemplates
	);
	const actual = checkTemplates.map((text) =>
		templateIssues(text).filter((issue) => !newCheck.test(issue))
	);

	expect(actual).toEqual(expected);
});

const goldenDir = path.resolve(import.meta.dirname, '../golden');
const detectTemplates = [
	'',
	'hostname sw-01\n',
	'interface GigabitEthernet1/0/1\n',
	'INTERFACE gigabitethernet1/0/1\n',
	'feature lacp\n',
	'mlag configuration\n',
	'ge-0/0/0 unit 0 family inet\n',
	'service password-encryption\nenable secret x\n',
	'service password-encryption\naaa new-model\n',
	'interface GigabitEthernet1/0/1\nfeature lacp\n',
	'feature lacp\ninterface Ethernet1\n',
	'interface GigabitEthernet1/0/1\n spanning-tree portfast\ninterface Ethernet1/1\n',
	'aaa new-model\ninterface ge-0/0/0 unit 0 family inet\n',
	'mlag configuration\ninterface Ethernet1/1\n',
	'feature lacp\nvpc domain 1\n',
	'interface Ethernet1/1\n',
	'banner motd\nHello\nEOF\n',
	'banner motd\n{# note #}\nHello\n  EOF  \n',
	'mlag configuration\n domain-id x\ninterface Ethernet1\n',
	'set system host-name r1\n',
	'interfaces {\n ge-0/0/0 {\n  unit 0 family inet\n',
	'interface GigabitEthernet1/0/1\n! uplink to xe-0/0/1\n',
	'interface GigabitEthernet1/0/1\n  # uplink to xe-0/0/1\n',
	'interface GigabitEthernet1/0/1\n{# uplink to xe-0/0/1 #}\n',
	'interface GigabitEthernet1/0/1 {# xe-0/0/1 #}\n',
	'{#\nfeature lacp\n#}\ninterface GigabitEthernet1/0/1\n',
	'username admin algorithm-type scrypt secret x\nspanning-tree portfast\ninterface range Gi1/0/1-2\n'
];

test('the platform is detected as in the legacy tool', async ({ page }) => {
	// The template of each golden case too; other entries in golden/ are ignored.
	const templates = [
		...readdirSync(goldenDir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map(({ name }) => readFileSync(path.join(goldenDir, name, 'template.j2'), 'utf8')),
		...detectTemplates
	];
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => input.map((text) => detectDialect(text)),
		templates
	);

	expect(templates.map((text) => detectPlatform(text))).toEqual(expected);
});

const varsFiles = [
	'',
	[
		'# Access switch',
		'[HOSTNAME]',
		'description = Device name, as in the CMDB',
		'placeholder = sw-lab-01',
		'type = hostname',
		'category = Identity',
		'',
		'[MGMT_VLAN]',
		'type = vlan',
		'range = 2-4094',
		'default = 10',
		'category = Management',
		'',
		'[LOG_HOST]',
		'description = "Syslog server # optional"',
		'required = false',
		"regex = '^#?\\d+$'",
		'error = Enter digits # shown under the field',
		'',
		'[DOMAIN]',
		'choices = [corp.example, lab.example]',
		'group = dns',
		'requires = [LOG_HOST, HOSTNAME]',
		'secret = true',
		''
	].join('\n'),
	'label = x\ntype = int\n[A]\ndescription = x\n',
	'[A]\nlabel = x\nDescription = x\nA: x\n= x\n[B\n',
	'[A]\ntype = int\ntype = vlan\ndefault = 1\ndefault =\n',
	"[A]\nerror = \"x\nplaceholder = '\nregex = \"x'\ndescription = 'x'\n",
	'[bad name]\n[-x]\n[ ]\n[  A.b-c  ]\n[x y] # z\n[x y]\n',
	'[ \r ]\n[\rA\u2028]\ndefault = 1\n',
	'[A]\ntype = int\n[B]\n[A]\ndefault = 1\n[C]\n[C]\n',
	'[A]\r\ndescription = Port "#1" uplink # note\r\nplaceholder = Don\'t # x\r\ndefault = 1\r\n[B]\r\n',
	'  [A]  \n\tdefault\t=\t1\t\n# [B]\n  # x\ndescription = a # b # c\n',
	'[A]\ndescription = "a" "b"\nplaceholder = \'a\' or \'b\'\ndefault = "a#b" #c\n'
];

// A name that fails only on its first character is told so on purpose; see vars.test.ts.
const intendedMessage = (error: string): string =>
	error.replace(
		/^(Line \d+: Invalid variable name '[\w.-]+') \(.*\)$/,
		'$1 (must start with a letter or `_`)'
	);

// A name such as __proto__ is read like any other, where 1.x drops it; see vars.test.ts.
test('vars files are read as in the legacy tool', async ({ page }) => {
	const keys = [
		'category',
		'description',
		'placeholder',
		'default',
		'group',
		'type',
		'regex',
		'error'
	] as const;
	const parseStep =
		/^Line \d+: (?:Invalid variable name|`\w+` appears before|Unrecognized|Duplicate key|Unbalanced quotes|Duplicate variable name)/;
	await page.goto(legacy);
	const expected = await page.evaluate(
		({ files, keys }) =>
			files.map((text) => {
				const errors: string[] = [];
				const fields = Object.entries(parseINI(text, errors)).map(([name, def]) => [
					name,
					...keys.map((key) => def[key] ?? '')
				]);
				return { fields, errors };
			}),
		{ files: varsFiles, keys }
	);

	const actual = varsFiles.map((text) => {
		const { entries, issues } = parseVarsFile(text);
		return {
			fields: [...entries.values()].map(({ name, settings }) => [
				name,
				...keys.map((key) => settings.get(key)?.value ?? '')
			]),
			errors: issues.map(({ line, message }) => `Line ${String(line)}: ${message}`)
		};
	});
	expect(actual).toEqual(
		expected.map(({ fields, errors }) => ({
			fields,
			errors: errors.filter((error) => parseStep.test(error)).map(intendedMessage)
		}))
	);
});

const fieldValues = [
	'',
	' ',
	'0',
	'1',
	'007',
	'4094',
	'4095',
	'-1',
	'1.5',
	' 10 ',
	'1e3',
	'\u{663}',
	'10.0.0.1',
	'10.0.0.01',
	'256.0.0.1',
	'10.0.0',
	'10.0.0.1.2',
	'0.0.0.0',
	'255.255.255.255',
	'255.255.255.0',
	'255.255.254.0',
	'255.0.255.0',
	'128.0.0.0',
	'0.0.0.255',
	'0.0.1.255',
	'0.255.0.255',
	'127.255.255.255',
	'sw-01',
	'Sw_1',
	'1sw',
	'sw-',
	'sw.lab',
	'a',
	`s${'w'.repeat(62)}`,
	`s${'w'.repeat(63)}`
];
const fieldRules = [
	{ type: 'int', range: null, regex: null, error: null, choices: null },
	{ type: 'int', range: [10, 4000], regex: null, error: null, choices: null },
	{ type: 'vlan', range: null, regex: null, error: null, choices: null },
	{ type: 'vlan', range: [2, 1000], regex: null, error: 'Pick a user VLAN', choices: null },
	{ type: 'vlan', range: [2, 1000], regex: null, error: null, choices: null },
	{ type: 'ipv4', range: null, regex: '^10\\.', error: null, choices: null },
	{ type: 'mask', range: null, regex: null, error: null, choices: null },
	{ type: 'wildcard', range: null, regex: null, error: null, choices: null },
	{ type: 'hostname', range: null, regex: null, error: null, choices: null },
	{ type: null, range: null, regex: '^\\d{1,3}$', error: null, choices: null },
	{ type: null, range: null, regex: '^\\d{1,3}$', error: 'Three digits at most', choices: null },
	{ type: 'int', range: [1, 9], regex: '^0', error: null, choices: ['a', 'b'] }
] as const;

test('field values are checked as in the legacy tool', async ({ page }) => {
	const types = Object.keys(fieldTypes) as FieldTypeId[];
	await page.goto(legacy);
	const expected = await page.evaluate(
		({ values, rules, types }) => ({
			tests: types.map((type) => values.map((value) => FIELD_TYPES[type]?.test(value))),
			errors: rules.map(({ type, range, regex, error, choices }) =>
				values.map((value) =>
					fieldError(value, {
						type,
						range: range ? [...range] : null,
						compiledRegex: regex === null ? null : new RegExp(regex),
						error,
						choices: choices ? [...choices] : null
					})
				)
			)
		}),
		{ values: fieldValues, rules: fieldRules, types }
	);

	expect({
		tests: types.map((type) => fieldValues.map((value) => fieldTypes[type].test(value))),
		errors: fieldRules.map(({ regex, ...rules }) =>
			fieldValues.map(
				(value) =>
					engineFieldError(value, { ...rules, regex: regex === null ? null : new RegExp(regex) }) ??
					''
			)
		)
	}).toEqual(expected);
});

// On purpose, quoted list items keep their commas and a quote that doesn't wrap an item stays (see
// vars.test.ts), a range is cut to its type's bounds, empty `choices` are ignored, a default is
// checked without its outer spaces, and every alternative of a regex needs both anchors (see
// fields.test.ts).
const definitionFiles = [
	...varsFiles,
	[
		'[HOSTNAME]',
		'type = hostname',
		'default = sw-01',
		'[MGMT_VLAN]',
		'type = vlan',
		'range = 2 - 1000',
		'default = 1001',
		'error = Use a VLAN from 2 to 1000',
		'[UPLINK_VLANS]',
		'description = Trunk VLANs',
		'regex = ^\\d+(,\\d+)*$',
		'default = 10,20',
		'[NTP]',
		'type = ipv4',
		'requires = [NTP_KEY, NTP_ID]',
		'group = ntp',
		'[NTP_KEY]',
		'secret = TRUE',
		'group = ntp',
		'required = true',
		'[NTP_ID]',
		'type = int',
		'requires = NTP_KEY',
		'required = no',
		'[SPEED]',
		'choices = [auto, 1000, "10000", auto]',
		'default = 100',
		'secret = true',
		'type = int',
		'[DUPLEX]',
		'choices = [full]',
		'[MODE]',
		'choices = access, trunk',
		'default = trunk',
		'type = vlan',
		'[NOTE]',
		'error = Too long',
		'secret = maybe',
		''
	].join('\n'),
	'[A]\ntype = ip\nrange = 10-2\n[B]\nrange = 1-9\n[C]\ntype = ipv4\nrange = 1-9\n[D]\nrange = x\n',
	"[A]\nregex = [\n[B]\nregex = '^a'\n[C]\nregex = 'a$'\n[D]\nregex = '(^a$)'\n[E]\nregex = '(?:^a$)'\n[F]\nregex = '(^a)|(b$)'\n[G]\nregex = '^a\\$'\n[H]\nregex = '^a\\\\$'\n[I]\nregex = '^[(]a$'\n",
	'[A]\ntype = int\ndefault = x\nregex = ^\\d$\n[B]\ntype = int\nrange = 1-9\ndefault = 10\n[C]\nrequires = []\ndefault = x\n[D]\nrequired =\nsecret =\n[E]\ngroup = g\ndefault = 1\ngroup = h\n[F]\ngroup =\n',
	"[J]\nregex = '(^[)]a$)'\n[K]\nregex = '(^\\)a$)'\n[L]\nrequired = ' false '\n[M]\ntype = ip\nerror = x\n[N]\nchoices = [a, b]\ntype = ip\n[O]\ntype = int\nrange = 1-9\ndefault = x\n[P]\nrequires = ' B '\n",
	'[A]\ncategory = One\n[B]\n[C]\ncategory = Two\n[D]\ncategory = One\n[E]\ncategory = Two\n[F]\ncategory = Two\n',
	'[A]\ngroup = g\nrequires = [A, B, Z]\n[B]\ngroup = g\n[C]\ngroup = h\nrequires = C\n[D]\ngroup = 1\n[E]\ngroup = i\n[E]\ngroup = j\n',
	"[A]\nchoices = [ \"x\" , 'y z', it's ] # note\nrequires = ['B'] # C\n[B]\n"
];

// A definition that a repeated name replaces gets no checks, categories and groups are judged by
// the definitions that stay, and an invalid name gets no field, since no template can use it; see
// fields.test.ts.
test('vars files are checked as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(files) =>
			files.map((text) => {
				const errors: string[] = [];
				const fields = Object.entries(parseINI(text, errors)).map(([name, field]) => [
					name,
					field['category'],
					field['description'],
					field['placeholder'],
					field['default'],
					field['required'],
					field['group'],
					field['requires'],
					field['secret'],
					Object.hasOwn(FIELD_TYPES, String(field['type'])) ? field['type'] : null,
					field['range'],
					field['compiledRegex'] instanceof RegExp ? field['compiledRegex'].source : null,
					field['error'],
					field['choices']
				]);
				return { fields, errors };
			}),
		definitionFiles
	);

	const actual = definitionFiles.map((text) => {
		const { fields, issues } = readVarsFile(text);
		return {
			fields: [...fields.values()].map((field) => [
				field.name,
				field.category,
				field.description,
				field.placeholder,
				field.default,
				field.required,
				field.group,
				field.requires,
				field.secret,
				field.type,
				field.range,
				field.regex?.source ?? null,
				field.error,
				field.choices
			]),
			errors: issues.map(({ line, message }) => `Line ${String(line)}: ${message}`)
		};
	});
	expect(actual).toEqual(
		expected.map(({ fields, errors }) => ({
			fields: fields.filter(([name]) => engine.VAR_NAME_RE.test(String(name))),
			errors: errors.map(intendedMessage)
		}))
	);
});

const detectionFiles = ['', '[HOST]\ntype = hostname\n[UNUSED]\ncategory = Spare\nsecret = true\n'];

const detectionTemplates = [
	...templates,
	...expressions.map((expression) => `{{${expression}}}`),
	'',
	'hostname {{ HOST }}\n',
	'{% if SNMP %}\nsnmp {{ COMMUNITY }}\n{% endif %}\nhostname {{ HOST }}\n',
	'{{ A }}{{A}}{{ A | upper }}{% if A %}{% endif %}',
	'{{ [HOST, A, HOST] | join }}',
	'{# {{ OLD }} #}\n{{ NEW }}\n',
	'{{ HOST }\n}}\n',
	'a {{ X } {% if VLAN %}b{% endif %} {{ Y }}\n{{ Z }}\n',
	'{% if .x %}{% if -y %}{% if not %}{% if not not %}'
];

test('template variables are detected as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		({ files, templates }) =>
			files.flatMap((file) =>
				templates.map((template) => {
					varsFromFile = file === '' ? {} : parseINI(file, []);
					templateSource = canonicalizeMarkers(template);
					originalTemplateSource = templateSource;
					sectionRecords = deriveRecordsFromTemplate(templateSource);
					autoDetectVars();
					return Object.entries(variableDefs).map(([name, field]) => [
						name,
						field['category'],
						field['description'],
						field['placeholder'],
						field['default'],
						field['required'],
						field['group'],
						field['requires'],
						field['secret'],
						field['type'],
						field['range'],
						field['error'],
						field['choices']
					]);
				})
			),
		{ files: detectionFiles, templates: detectionTemplates }
	);

	const actual = detectionFiles.flatMap((file) =>
		detectionTemplates.map((template) =>
			[...withTemplateFields(readVarsFile(file).fields, template).values()].map((field) => [
				field.name,
				field.category,
				field.description,
				field.placeholder,
				field.default,
				field.required,
				field.group,
				field.requires,
				field.secret,
				field.type,
				field.range,
				field.error,
				field.choices
			])
		)
	);
	// By name: 1.x puts condition-only names last; the engine keeps first use (see fields.test.ts).
	const byName = (rows: unknown[][][]): unknown[][][] =>
		rows.map((fields) => fields.toSorted(([a], [b]) => String(a).localeCompare(String(b))));
	expect(byName(actual)).toEqual(byName(expected));
});

const sectionTemplates = [
	'',
	'hostname a\n',
	'!!! A\nx\n!!! B\ny\n',
	'### A\nx\n### B\ny\n',
	'!!!!! Important\nx\n!!!! Four\ny\n!!!!!!!! Eight\n',
	'!!!   Spaced name   \nx\n',
	'!!!\n!!! !\n!!!! !x\n!!!!!\n',
	'pre\n{{ X }}\n!!! A\n',
	'!!! A\n!!! B\nx',
	'  !!! Indented\n',
	'{# !!! inline #}\n{#\n!!! Hidden\n#}\n!!! Shown\n',
	'{# a #} !!! after a comment\n',
	'x {# open\n!!! In a comment\nclose #} !!! B\n!!! C\n{# x #}\n',
	'{% if A %}\n!!! Conditional\n{% endif %}\n',
	'!!! A !NOTE: badge\nx\n',
	'banner motd ^\n!!! In banner\n^\n!!! After\n',
	'banner motd ^C\n!!! In banner\n^C\n!!! After\n',
	'banner login ^ !NOTE: x\n!!! In\n^ !END: y\n!!! Out\n',
	'banner login ^Hi^\n!!! After\n',
	'banner motd ^\n!!! Never closes\n',
	'banner exec #\n!!! A\n#\n!!! B\n',
	'banner motd\n!!! A\nEOF\n!!! B\n',
	'banner motd\n### A\nEOF\n### B\n',
	'set system login message "x"\n### Junos\n',
	'{#\n!!! Hidden\n#}\n',
	'banner motd ^\n!!!   In  banner\n^\n',
	'banner motd ^\ntext\n!!! Closing ^\n!!! B\n',
	'banner motd ^\nbanner exec #\n^\n!!! A\n#\n',
	'{# banner motd ^ #}\n!!! A\n^\n!!! B\n',
	'{# note #}banner motd ^\n!!! A\n^\n!!! B\n',
	'banner motd !NOTE: set later\n!!! A\nx\n'
];

test('sections and markers are read as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) =>
			input.setups.flatMap(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return input.sectionTemplates.map((template) => ({
					sections: parseSections(template).map(({ name, isImportant, body }) => [
						name,
						isImportant,
						body
					]),
					canonical: canonicalizeMarkers(template),
					hasMarker: containsSectionMarker(template)
				}));
			}),
		{ setups, sectionTemplates }
	);

	const actual = setups.flatMap(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return sectionTemplates.map((template) => ({
			sections: sections
				.parseSections(compiled, template)
				.map(({ name, important, lines }) => [name, important, lines.join('\n')]),
			canonical: sections.canonicalMarkers(compiled, template),
			hasMarker: sections.hasMarker(compiled, template)
		}));
	});

	expect(actual).toEqual(expected);
});

// Sections without lines join differently on purpose; see sections.test.ts.
const cardCases: [template: string, edits: [index: number, text: string][]][] = [
	['', []],
	['hostname a\n', []],
	['!!! A\nx\n!!! B\ny\n', []],
	['!!! A\nx\n!!! B\ny\n', [[1, 'y2']]],
	['pre\n!!! A\nx\n', [[0, '']]],
	['{# c #}\n!NOTE: x\n!!! A\ny\n', []],
	['!NOTE: only a badge\n!!! A\nx\n', []],
	['x!NOTE: y\n!!! A\nz\n', []],
	['  \n!!! A\nx\n', []],
	['!!! A\nx\n!!! A\ny\n!!! B\nz\n!!! A\nw\n', []],
	['!!! A\n\n\n!!! B\ny\n', []],
	['!!!!! Important\nx\n', []],
	['!!! A\nx\n', [[0, '\n\nx2\n\n']]],
	['!!! A\nx', [[0, '']]],
	['pre\n!!! A\n\nx\n\n', []],
	['hostname a\n!!! B\n\n', []],
	['x {{ A }}\n### J\ny\n', [[1, 'z\n']]],
	['!!! A\n  indented\nx  \n!!! B\n   \n!!! C\ny\n', []]
];

test('section cards and joins match the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) =>
			input.setups.flatMap(([id, leader]) => {
				applyDialect(id);
				if (leader) refreshGenericLeader(`${leader.repeat(3)} Section`);
				return input.cardCases.map(([template, edits]) => {
					const records = deriveRecordsFromTemplate(canonicalizeMarkers(template));
					for (const [index, text] of edits) {
						const record = records[index];
						if (record) record.override = text;
					}
					return {
						cards: getNamedRecords(records).map((card) => [
							records.findIndex((record) => record.id === card.id),
							card.name,
							card.isImportant,
							card.displayBody,
							card.isEdited,
							card.isPreamble === true
						]),
						joined: assembleFromRecords(records)
					};
				});
			}),
		{ setups, cardCases }
	);

	const actual = setups.flatMap(([id, leader]) => {
		const compiled = syntax.compileSyntax(
			dialects[id],
			syntax.defaultOutputSettings,
			leader ?? undefined
		);
		return cardCases.map(([template, edits]) => {
			let next = 0;
			const records = sections
				.recordsFromTemplate(compiled, sections.canonicalMarkers(compiled, template), () => next++)
				.map((record, index) => {
					const edit = edits.find(([at]) => at === index);
					return edit ? { ...record, override: edit[1].split('\n') } : record;
				});
			return {
				cards: sections
					.sectionCards(compiled, records)
					.map((card) => [
						records.findIndex((record) => record.id === card.id),
						card.name,
						card.important,
						card.body,
						card.edited,
						card.setup
					]),
				joined: sections.joinRecords(compiled, records)
			};
		});
	});

	expect(actual).toEqual(expected);
});

type Edits = [index: number, text: string][];

const fullEdits: [template: string, edits: Edits, text: string, trimTolerant: boolean][] = [
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\nx\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\nx2\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A2\nx\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A2\nx2\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! B\ny\n!!! A\nx\n', false],
	['!!! A\nx\n!!! B\ny', [], '!!! B\ny\n!!! A\nx', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\nx\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\nx\n!!! N\nn\n!!! B\ny\n', false],
	['!!! A\nx\n!!! A\ny\n', [], '!!! A\ny\n!!! A\nx\n', false],
	['!!! A\nx\n!!! B\nx\n', [], '!!! C\nx\n!!! D\nx\n', false],
	['pre\n!!! A\nx\n', [], '!!! A\nx\n', false],
	['!!! A\nx\n', [], 'pre\n!!! A\nx\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\n\nx\n\n!!! B\ny\n', true],
	['!!! A\nx\n!!! B\ny\n', [], '!!! A\n\nx\n\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [], '!!!!! A\nx\n!!! B\ny\n', false],
	['!!! A\n!!! B\ny\n', [], '!!! A\n!!! B\ny\n', false],
	['!!! A\nx\n', [], '!!! A\n   \n', false],
	['!!! A\n\n!!! B\ny', [], '!!! C\n\n!!! B\ny', false],
	['!!! A\nx\n!!! B\ny\n', [[0, 'x2']], '!!! A\nx2\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [[0, 'x2']], '!!! A\nx\n!!! B\ny\n', false],
	['!!! A\nx\n!!! B\ny\n', [[1, 'y2']], '!!! C\ny2\n!!! A\nx\n', false],
	['!!! A\nx\n!!! A\ny', [], '!!! A\ny\n!!! A\nx', false],
	['!!! A\nx\n!!! B\nx', [], '!!! A\nx\n!!! C\nx', false]
];

const sectionEdits: [template: string, index: number, text: string][] = [
	['!!! A\nx\n!!! B\ny\n', 0, 'x\n!!! A2\nx2'],
	['!!! A\nx\n!!! B\ny\n', 1, '\ny\n\n'],
	['!!! A\nx\n!!! B\ny\n', 0, 'x2'],
	['!!! A\nx\n!!! B\ny\n', 0, '{#\n!!! Not a marker\n#}'],
	['pre\n!!! A\nx\n', 0, 'pre\n!!!!! Important\ni'],
	['!!! A\nx\n!!! B\ny\n', 1, 'y\n!!! A\nz'],
	['!!! A\nx\n!!! B\ny\n', 0, '\nx\n!!! A2\nx2']
];

const resets: [template: string, text: string, index: number][] = [
	['!!! A\nx\n!!! B\ny\n', '!!! A\nx2\n!!! N\nn\n!!! B\ny\n', 0],
	['!!! A\nx\n!!! B\ny\n', '!!! A\nx2\n!!! N\nn\n!!! B\ny\n', 1],
	['!!! A\nx\n!!! B\ny\n', '!!! A\nx2\n!!! N\nn\n!!! B\ny\n', 2]
];

test('edits are matched to sections as in the legacy tool', async ({ page }) => {
	await page.goto(legacy);
	const expected = await page.evaluate(
		(input) => {
			applyDialect('ios');
			templateSource = null;
			const load = (template: string, edits: [number, string][] = []): LegacyRecord[] => {
				const records = deriveRecordsFromTemplate(canonicalizeMarkers(template));
				for (const [index, text] of edits) {
					const record = records[index];
					if (record) record.override = text;
				}
				return records;
			};
			const rows = (prior: LegacyRecord[], records: LegacyRecord[]) =>
				records.map(({ id, name, isImportant, baselineBody, override }) => {
					const from = prior.findIndex((record) => record.id === id);
					return [from === -1 ? null : from, name, isImportant, baselineBody, override];
				});
			return {
				full: input.fullEdits.map(([template, edits, text, trimTolerant]) => {
					const prior = load(template, edits);
					return rows(prior, disassembleFullEdit(prior, text, trimTolerant));
				}),
				sections: input.sectionEdits.map(([template, index, text]) => {
					const prior = load(template, [[index, text]]);
					sectionRecords = prior;
					commitSectionEdit(prior[index]?.id ?? -1);
					return rows(prior, sectionRecords);
				}),
				resets: input.resets.map(([template, text, index]) => {
					const prior = load(template);
					sectionRecords = disassembleFullEdit(prior, text, false);
					resetSectionEdit(sectionRecords[index]?.id ?? -1);
					return rows(prior, sectionRecords);
				})
			};
		},
		{ fullEdits, sectionEdits, resets }
	);

	const ios = syntax.compileSyntax(dialects.ios, syntax.defaultOutputSettings);
	const load = (template: string, edits: Edits = []) => {
		let next = 0;
		const newId = () => next++;
		const records = edits.reduce(
			(current, [index, text]) => sections.editSection(current, index, text),
			sections.recordsFromTemplate(ios, sections.canonicalMarkers(ios, template), newId)
		);
		return { records, newId };
	};
	const rows = (prior: sections.SectionRecord[], records: sections.SectionRecord[]) =>
		records.map(({ id, name, important, baseline, override }) => {
			const from = prior.findIndex((record) => record.id === id);
			return [
				from === -1 ? null : from,
				name,
				important,
				baseline?.join('\n') ?? null,
				override?.join('\n') ?? null
			];
		});
	const actual = {
		full: fullEdits.map(([template, edits, text, trimTolerant]) => {
			const { records, newId } = load(template, edits);
			return rows(records, sections.matchEdit(ios, records, text, newId, trimTolerant));
		}),
		sections: sectionEdits.map(([template, index, text]) => {
			const { records, newId } = load(template, [[index, text]]);
			return rows(records, sections.commitSectionEdit(ios, records, index, newId));
		}),
		resets: resets.map(([template, text, index]) => {
			const { records, newId } = load(template);
			const edited = sections.matchEdit(ios, records, text, newId);
			return rows(records, sections.resetSection(edited, edited[index]?.id ?? -1));
		})
	};

	expect(actual).toEqual(expected);
});

const definition = {
	category: 'Basics',
	description: 'Device name',
	placeholder: 'sw-01',
	default: '',
	required: true,
	group: null,
	requires: null,
	secret: false,
	type: 'hostname',
	range: null,
	regex: '^sw-',
	compiledRegex: {},
	error: null,
	choices: null
};

const session = {
	schemaVersion: 1,
	dialect: 'ios',
	templateSource: '!!! Base\nhostname {{ HOST }}\n!!! Access\nvlan {{ VLAN }}\n',
	originalTemplateSource: '!!! Base\nhostname {{ HOST }}\n!!! Access\nvlan {{ VLAN }}\n',
	templateFileName: 'switch.j2',
	varsFileName: 'switch.vars.ini',
	varsFromFile: {
		HOST: definition,
		PASS: { ...definition, type: null, regex: null, secret: true, required: false },
		VLAN: { ...definition, type: 'vlan', regex: null, range: [2, 100], choices: ['10', '20'] }
	},
	variableDefs: { HOST: definition },
	formValues: { HOST: 'sw-01', VLAN: '10' },
	sections: [
		{ name: 'Base', isImportant: true, baselineBody: 'hostname {{ HOST }}', override: null },
		{ name: 'Access', isImportant: false, baselineBody: 'vlan {{ VLAN }}\n', override: 'vlan 30\n' }
	]
};

// Loose definition values (" TRUE ", "5") are read as flags and numbers on purpose; see
// session.test.ts.
const sessions: unknown[] = [
	session,
	{ ...session, dialect: 'generic', leader: '#' },
	{ ...session, dialect: 'generic', originalTemplateSource: '### A\nx\n' },
	{ ...session, dialect: 'generic', leader: '//', originalTemplateSource: '### A\nx\n' },
	{
		...session,
		dialect: 'junos',
		templateSource: '### A\r\nset {{ X }}\rend\r\n',
		originalTemplateSource: '### A\r\nset {{ X }}\r\n'
	},
	{ ...session, dialect: undefined, varsFromFile: {}, formValues: {} },
	{ ...session, templateSource: null, originalTemplateSource: null, sections: [] },
	{
		...session,
		sections: [{ name: null }, { name: 'B', baselineBody: null, override: '{{ NEW }}' }]
	},
	{ ...session, varsFromFile: { BAD: { ...definition, regex: '(' } } },
	{ ...session, templateFileName: '' },
	{ ...session, templateFileName: '', templateSource: null, originalTemplateSource: null },
	{ ...session, variableDefs: { HOST: { ...definition, choices: ['a', 'b'], secret: true } } },
	{
		...session,
		sections: [
			{ name: null, baselineBody: null, override: null },
			{ name: 'A', baselineBody: 'x', override: null },
			{ name: 'B', isImportant: true, baselineBody: null, override: null },
			{ name: 'C', baselineBody: 'y\n', override: '' }
		]
	}
];

const invalidSessions: unknown[] = [
	null,
	'session',
	{ ...session, schemaVersion: 2 },
	{ ...session, templateSource: 5 },
	{ ...session, originalTemplateSource: undefined },
	{ ...session, templateFileName: null },
	{ ...session, varsFileName: 1 },
	{ ...session, variableDefs: [] },
	{ ...session, varsFromFile: null },
	{ ...session, formValues: 'x' },
	{ ...session, sections: {} },
	{ ...session, dialect: 'vyos' },
	{ ...session, dialect: 5 },
	{ ...session, sections: [null] },
	{ ...session, sections: [{ name: 1 }] },
	{ ...session, sections: [{ name: 'A', baselineBody: 1 }] },
	{ ...session, sections: [{ name: 'A', override: false }] },
	{ ...session, variableDefs: { A: null } },
	{ ...session, varsFromFile: { A: { description: 1 } } },
	{ ...session, varsFromFile: { A: { choices: 'a' } } }
];

test('version 1 sessions load as in the legacy tool', async ({ page }) => {
	const expected = [];
	for (const saved of sessions) {
		await page.goto(legacy);
		expected.push(
			await page.evaluate((text) => {
				Object.assign(globalThis, {
					readFileAsText: (_file: File, _error: string, onLoad: (event: unknown) => void) => {
						onLoad({ target: { result: text } });
					}
				});
				processSessionFile(new File([text], 'saved.session.json'));
				const rows = (defs: Record<string, Record<string, unknown>>) =>
					Object.entries(defs).map(([name, field]) => [
						name,
						field['category'],
						field['description'],
						field['placeholder'],
						field['default'],
						field['required'],
						field['group'],
						field['requires'],
						field['secret'],
						Object.hasOwn(FIELD_TYPES, String(field['type'])) ? field['type'] : null,
						field['range'],
						field['compiledRegex'] instanceof RegExp ? field['compiledRegex'].source : null,
						field['error'],
						field['choices']
					]);
				return {
					platform: Object.keys(DIALECTS).find((id) => DIALECTS[id] === DIALECT),
					comment: COMMENT,
					template: templateSource,
					originalTemplate: originalTemplateSource,
					templateFileName,
					varsFileName,
					fileFields: rows(varsFromFile),
					fields: rows(variableDefs),
					values: Object.entries(formValues),
					sections: sectionRecords.map(({ name, isImportant, baselineBody, override }) => [
						name,
						isImportant,
						baselineBody,
						override
					]),
					assembled: assembleFromRecords(sectionRecords)
				};
			}, JSON.stringify(saved))
		);
	}

	const rows = (fields: ReadonlyMap<string, Field>) =>
		[...fields.values()].map((field) => [
			field.name,
			field.category,
			field.description,
			field.placeholder,
			field.default,
			field.required,
			field.group,
			field.requires,
			field.secret,
			field.type,
			field.range,
			field.regex?.source ?? null,
			field.error,
			field.choices
		]);
	const actual = sessions.map((saved) => {
		let next = 0;
		const { session: loaded } = readSessionV1(JSON.stringify(saved), () => next++);
		if (!loaded) return null;
		const platform = loaded.platform ?? 'ios';
		const compiled = syntax.compileSyntax(
			dialects[platform],
			syntax.defaultOutputSettings,
			loaded.leader ?? syntax.markerLeader(loaded.originalTemplate ?? '')
		);
		// As the app loads it: a session with a template detects its fields again.
		const fields =
			loaded.template === null
				? loaded.fields
				: withTemplateFields(loaded.fileFields, sections.joinRecords(compiled, loaded.sections));
		return {
			platform,
			comment: compiled.comment,
			template: loaded.template,
			originalTemplate: loaded.originalTemplate,
			templateFileName: loaded.templateFileName,
			varsFileName: loaded.varsFileName,
			fileFields: rows(loaded.fileFields),
			fields: rows(fields),
			values: [...loaded.values],
			sections: loaded.sections.map(({ name, important, baseline, override }) => [
				name,
				important,
				baseline?.join('\n') ?? null,
				override?.join('\n') ?? null
			]),
			assembled: sections.joinRecords(compiled, loaded.sections)
		};
	});
	expect(actual).toEqual(expected);

	await page.goto(legacy);
	const errors = await page.evaluate(
		(files) => files.map((saved) => validateSessionV1(saved)),
		invalidSessions
	);
	expect(
		invalidSessions.map((saved) => readSessionV1(JSON.stringify(saved), () => 0).error)
	).toEqual(errors);
});
