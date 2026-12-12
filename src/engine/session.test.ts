import { describe, expect, it } from 'vitest';
import { readSessionV1 } from './session.ts';

const counter = (): (() => number) => {
	let next = 0;
	return () => next++;
};

const saved = {
	schemaVersion: 1,
	dialect: 'generic',
	leader: '#',
	templateSource: '### A\r\nhostname {{ HOST }}\r\n',
	originalTemplateSource: '### A\nhostname {{ HOST }}\n',
	templateFileName: 'switch.j2',
	varsFileName: 'switch.vars.ini',
	varsFromFile: {
		HOST: {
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
		}
	},
	variableDefs: {},
	formValues: { HOST: 'sw-01', COUNT: 5 },
	sections: [
		{ name: 'A', isImportant: false, baselineBody: 'hostname {{ HOST }}\n', override: null }
	]
};

const read = (session: unknown) => readSessionV1(JSON.stringify(session), counter());

describe('readSessionV1', () => {
	it('reads a saved session', () => {
		const { session } = read(saved);

		expect(session).toMatchObject({
			platform: 'generic',
			leader: '#',
			template: '### A\nhostname {{ HOST }}\n',
			templateFileName: 'switch.j2'
		});
		expect(session?.fileFields.get('HOST')).toMatchObject({
			category: 'Basics',
			required: true,
			type: 'hostname',
			regex: /^sw-/
		});
		expect(session?.sections).toEqual([
			{ id: 0, name: 'A', important: false, baseline: ['hostname {{ HOST }}', ''], override: null }
		]);
	});

	it('keeps only text values', () => {
		expect([...(read(saved).session?.values ?? [])]).toEqual([['HOST', 'sw-01']]);
	});

	it('fills in what an older definition leaves out', () => {
		const field = read({
			...saved,
			variableDefs: { A: { description: 'x', type: 'ip', regex: '(' } }
		}).session?.fields.get('A');

		expect(field).toMatchObject({
			category: '',
			required: false,
			type: null,
			regex: null,
			choices: null
		});
	});

	it('names a template made in 1.x that was saved without a name', () => {
		expect(read({ ...saved, templateFileName: '' }).session?.templateFileName).toBe(
			'untitled.template.config'
		);
		expect(
			read({ ...saved, templateFileName: '', templateSource: null }).session?.templateFileName
		).toBe('');
	});

	it('reads loosely typed definitions', () => {
		const fields = read({
			...saved,
			variableDefs: {
				A: { choices: [10, 'x', true], secret: true, required: ' TRUE ', default: 10 },
				B: { range: ['1', 5], required: 'false', secret: 'true' },
				C: { range: '1-5', required: '' },
				D: { range: [' 0.5', '+5', 'x'], required: 1, group: 1 },
				E: { group: false, default: 0 },
				F: { choices: [0, 1], default: 0, group: 0 }
			}
		}).session?.fields;

		expect(fields?.get('A')).toMatchObject({
			choices: ['10', 'x', 'true'],
			secret: true,
			required: true,
			default: '10'
		});
		expect(fields?.get('B')).toMatchObject({ range: [1, 5], required: false, secret: true });
		expect(fields?.get('C')).toMatchObject({ range: null, required: false });
		expect(fields?.get('D')).toMatchObject({ range: [0.5, 5], required: true, group: '1' });
		expect(fields?.get('E')).toMatchObject({ group: null, default: '' });
		expect(fields?.get('F')).toMatchObject({ group: null, default: '0' });
	});

	it('reads empty choices and a range past its type as a vars file does', () => {
		const fields = read({
			...saved,
			variableDefs: {
				A: { type: 'vlan', range: [2, 5000] },
				B: { type: 'vlan', range: [5000, 6000] },
				C: { choices: [] }
			}
		}).session?.fields;

		expect(fields?.get('A')).toMatchObject({ range: [2, 4094] });
		expect(fields?.get('B')).toMatchObject({ range: null });
		expect(fields?.get('C')).toMatchObject({ choices: null });
	});

	it('rejects definition values 1.x could not use', () => {
		for (const def of [
			{ range: ['a', 5] },
			{ range: [1] },
			{ range: [1, ' '] },
			{ secret: 'yes' },
			{ choices: [null] },
			{ choices: [['a']] }
		]) {
			expect(read({ ...saved, variableDefs: { A: def } }).error).toBe(
				'Malformed definition for A in variableDefs'
			);
		}
	});

	it('loads nothing from a file it cannot use', () => {
		expect(readSessionV1('{', counter())).toEqual({ session: null, error: 'Not valid JSON' });
		expect(read({ ...saved, schemaVersion: 2 }).error).toBe('Unsupported session version: 2');
		expect(read({ ...saved, dialect: 'vyos' }).error).toBe('Unknown platform: vyos');
		expect(read({ ...saved, sections: [{ name: 1 }] }).error).toBe(
			'Section name must be a string or null'
		);
	});
});
