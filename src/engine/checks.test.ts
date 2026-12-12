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
			templateIssues(
				"{{ HOST | uppr }}\n{{ HOST | default(none) }}\n{{ HOST || upper }}\n{{ HOST | upper | }}\n{{ HOST | replace('a|b', 'c') }}\n"
			)
		).toEqual([
			'Unsupported filter `uppr` in `{{ HOST | uppr }}`',
			'Unsupported filter `default(none)` in `{{ HOST | default(none) }}`',
			'Empty filter in `{{ HOST || upper }}`',
			'Empty filter in `{{ HOST | upper | }}`',
			"Unsupported filter `replace('a|b', 'c')` in `{{ HOST | replace('a|b', 'c') }}`"
		]);
	});

	it('asks for the separator of a join', () => {
		expect(
			templateIssues("{{ [A, B] | join }}\n{{ [A, B] | join(',') }}\n{{ [A, B] | join('') }}\n")
		).toEqual([
			"`join` without a separator in `{{ [A, B] | join }}` joins with nothing; write `join(',')` or `join('')`"
		]);
	});

	it('flags invalid expressions and conditions', () => {
		expect(templateIssues("{{ LOG HOST }}\n{% if A == 'x' %}\n{% endif %}\n")).toEqual([
			'Invalid variable expression `{{ LOG HOST }}`',
			"Unsupported condition `{% if A == 'x' %}`"
		]);
		expect(templateIssues('{% if -A %}\nx\n{% endif %}\n')).toEqual([
			'Unsupported condition `{% if -A %}`'
		]);
		expect(templateIssues("{{ A | default('}}') }} {{ B | default('{{') }}")).toEqual([]);
		expect(templateIssues('{{ 10G_UPLINK }}\n{% if 1A %}\nx\n{% endif %}\n')).toEqual([
			'Invalid variable expression `{{ 10G_UPLINK }}`',
			'Unsupported condition `{% if 1A %}`'
		]);
		expect(templateIssues("x {{ A | default('none) }} on {{ B | default('Gi0/1') }}")).toEqual([
			"Unsupported filter `default('none)` in `{{ A | default('none) }}`"
		]);
		expect(templateIssues('{{ A | default("C:\\") }}')).toEqual([
			'Unsupported filter `default("C:\\")` in `{{ A | default("C:\\") }}`'
		]);
	});

	it('flags tags that render copies as written', () => {
		const template = '{% if A %}\n{% else if B %}\n{%- else -%}\n{% %}\n{% endif A %}\n';
		expect(templateIssues(template)).toEqual([
			'Unsupported tag `{% else if B %}`',
			'Unsupported tag `{%- else -%}`',
			'Unsupported tag `{% %}`',
			'Unsupported tag `{% endif A %}`'
		]);
		expect(templateIssues('{%- if A %\nx\n{%- endif -%}\n{%\n  - x\n%}\n')).toEqual([
			'Unbalanced `{% %}`',
			'Unsupported tag `{%- endif -%}`',
			'Unsupported tag `{% - x %}`'
		]);
	});

	it('checks a template full of unclosed tags quickly', () => {
		const started = performance.now();
		templateIssues('a {%\n'.repeat(20000));
		expect(performance.now() - started).toBeLessThan(100);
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
		expect(templateIssues('{{ {{ A }}\n')).toEqual([
			'Unbalanced `{{ }}`',
			'Invalid variable expression `{{ {{ A }}`'
		]);
	});
});
