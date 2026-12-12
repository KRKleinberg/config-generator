import { describe, expect, it } from 'vitest';
import { releasePage } from './release.ts';

describe('releasePage', () => {
	const page = { fileName: 'index.html', type: 'asset', source: '<html></html>' } as const;

	it('returns the page the build made', () => {
		expect(releasePage([page])).toBe('<html></html>');
	});

	it('fails when the build makes any other file, which the release would leave out', () => {
		const logo = { fileName: 'assets/logo.svg', type: 'asset', source: '<svg></svg>' } as const;
		const chunk = { fileName: 'assets/index.js', type: 'chunk' } as const;

		expect(() => releasePage([page, logo, chunk])).toThrow(
			'The build made files besides index.html: assets/logo.svg, assets/index.js'
		);
	});

	it('fails when the build makes no page', () => {
		expect(() => releasePage([])).toThrow('The build made no index.html');
	});
});
