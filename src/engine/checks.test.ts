import { describe, expect, it } from 'vitest';
import { templateIssues } from './checks.ts';

describe('templateIssues', () => {
	it('accepts a template that uses only supported syntax', () => {
		const template =
			"{# note #}\n{% if A %}\nhostname {{ HOST | default('x') | upper }}\n{% else %}\n{{ [A, B] | join(',') }}\n{% endif %}\n";
		expect(templateIssues(template)).toEqual([]);
	});

	it('names every unsupported tag once', () => {
		expect(
			templateIssues('{% for v in VLANS %}\n{% elif A %}\n{% endfor %}\n{% for x in Y %}\n')
		).toEqual([
			'Unsupported tag `{% for %}`',
			'Unsupported tag `{% elif %}`',
			'Unsupported tag `{% endfor %}`'
		]);
	});

	it('flags unknown, malformed and empty filters', () => {
		expect(
			templateIssues('{{ HOST | uppr }}\n{{ HOST | default(none) }}\n{{ HOST || upper }}\n')
		).toEqual([
			'Unsupported filter `uppr` in `{{ HOST | uppr }}`',
			'Unsupported filter `default(none)` in `{{ HOST | default(none) }}`',
			'Empty filter in `{{ HOST || upper }}`'
		]);
	});

	it('flags invalid expressions and conditions', () => {
		expect(templateIssues("{{ LOG HOST }}\n{% if A == 'x' %}\n{% endif %}\n")).toEqual([
			'Invalid variable expression `{{ LOG HOST }}`',
			"Unsupported condition `{% if A == 'x' %}`"
		]);
	});

	it('flags unpaired comments, braces and tags', () => {
		expect(templateIssues('a {# one\n{# two #}\nb #}\n')).toEqual(['Unpaired `{# #}` comment']);
		expect(templateIssues('{# open\n{{ A }\n{% if A %}\n{% else %}\n{% else %}\n')).toEqual([
			'Unpaired `{# #}` comment',
			'Unbalanced `{{ }}`',
			'`{{ }}` split across lines',
			'`{% else %}` without a matching `{% if %}`',
			'`{% if A %}` without a matching `{% endif %}`'
		]);
	});
});
