import { describe, expect, it } from 'vitest';
import { addCsp, contentSecurityPolicy } from './csp.ts';

describe('contentSecurityPolicy', () => {
	it('pins each inline script and style by hash', () => {
		const policy = contentSecurityPolicy(
			'<script type="module">alert(1)</script><style>p{color:red}</style>'
		);

		expect(policy).toContain("script-src 'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='");
		expect(policy).toContain("style-src 'sha256-");
	});

	it('allows no styles when the page has none', () => {
		expect(contentSecurityPolicy('<script>alert(1)</script>')).toContain("style-src 'none'");
	});

	it('blocks everything else and enforces Trusted Types', () => {
		const policy = contentSecurityPolicy('');

		expect(policy).toContain("default-src 'none'");
		expect(policy).toContain("require-trusted-types-for 'script'");
	});
});

describe('addCsp', () => {
	it('puts the policy first in the head', () => {
		const html = addCsp('<html><head><script>alert(1)</script></head></html>');

		expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script>'));
	});

	it('fails when there is no head', () => {
		expect(() => addCsp('<script>alert(1)</script>')).toThrow('No <head>');
	});
});
