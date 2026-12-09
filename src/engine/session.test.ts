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

	it('loads nothing from a file it cannot use', () => {
		expect(readSessionV1('{', counter())).toEqual({ session: null, error: 'Not valid JSON' });
		expect(read({ ...saved, schemaVersion: 2 }).error).toBe('Unsupported session version: 2');
		expect(read({ ...saved, dialect: 'vyos' }).error).toBe('Unknown platform: vyos');
		expect(read({ ...saved, sections: [{ name: 1 }] }).error).toBe(
			'Section name must be a string or null'
		);
	});
});
