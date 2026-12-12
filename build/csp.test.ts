import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addCsp, contentSecurityPolicy } from './csp.ts';

const hash = (body: string) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`;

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

	it('reads no tags inside scripts and comments', () => {
		const policy = contentSecurityPolicy(
			'<!-- <script>x()</script> --><script>const tag = "<style>";</script><style>p{}</style>'
		);

		expect(policy).toContain(`script-src ${hash('const tag = "<style>";')};`);
		expect(policy).toContain(`style-src ${hash('p{}')};`);
		expect(contentSecurityPolicy('<noscript><script>x()</script></noscript>')).toContain(
			"script-src 'none'"
		);
	});

	it('ends each element at its first closing tag in any case', () => {
		const policy = contentSecurityPolicy('<SCRIPT>a()</Script ><script>b()</script>');

		expect(policy).toContain(`script-src ${hash('a()')} ${hash('b()')};`);
	});

	it('allows images only from data: URLs', () => {
		expect(contentSecurityPolicy('')).toContain('img-src data:;');
	});

	it('blocks everything else and enforces Trusted Types', () => {
		const policy = contentSecurityPolicy('');

		expect(policy).toContain("default-src 'none'");
		expect(policy).toContain("require-trusted-types-for 'script'");
	});
});

describe('addCsp', () => {
	const page = (head: string) => `<html><head><meta charset="UTF-8" />${head}</head></html>`;

	it('puts the policy right after the charset, before every script', () => {
		const html = addCsp(page('<title>x</title><script>alert(1)</script>'));

		expect(html).toMatch(
			/^<html><head><meta charset="UTF-8" \/>\n\t\t<meta http-equiv="Content-Security-Policy"/
		);
		expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script>'));
	});

	it('fails when there is no charset, or an element other than html or head comes before it', () => {
		expect(() => addCsp('<html><head><script>alert(1)</script></head></html>')).toThrow(
			'No <meta charset>'
		);
		for (const before of ['<script>alert(1)</script>', '<base href="x/">', '<title>x</title>']) {
			expect(() => addCsp(`<html><head>${before}<meta charset="UTF-8" /></head></html>`)).toThrow(
				'Only <html> and <head> may come before <meta charset>'
			);
		}
		expect(() => addCsp('<head></head><body><meta charset="UTF-8" /></body>')).toThrow(
			'Only <html> and <head> may come before <meta charset>'
		);
	});

	it('reads attributes in order, never inside the value of another', () => {
		expect(() =>
			addCsp('<head><meta content="a charset=b" /><meta charset="UTF-8" /></head>')
		).toThrow('Only <html> and <head> may come before <meta charset>');
		expect(() => addCsp(page('<link title="x rel=icon" rel=stylesheet href="a.css">'))).toThrow(
			'A stylesheet or module still loads from a file'
		);
		expect(() => addCsp(page('<script type="a src=b" SRC=x.js></script>'))).toThrow(
			'A script still loads from a file'
		);
	});

	it('reads no charset inside a comment or the text of a title', () => {
		expect(() => addCsp('<head><!-- <meta charset="UTF-8"> --></head>')).toThrow(
			'No <meta charset>'
		);
		expect(() =>
			addCsp('<head><title><meta charset="UTF-8"></title><meta charset="UTF-8"></head>')
		).toThrow('Only <html> and <head> may come before <meta charset>');
	});

	it('fails when the charset ends past the first 1,024 bytes', () => {
		const head = (comment: string) => `<head><!--${comment}--><meta charset="UTF-8"></head>`;

		expect(addCsp(head('x'.repeat(989)))).toContain('Content-Security-Policy');
		expect(() => addCsp(head('x'.repeat(990)))).toThrow('past the first 1,024 bytes');
		expect(() => addCsp(head('\u{E4}'.repeat(495)))).toThrow('past the first 1,024 bytes');
	});

	it('fails on a page that still loads its bundle from files', () => {
		expect(() => addCsp(page('<script type="module" src="/assets/index.js"></script>'))).toThrow(
			'A script still loads from a file'
		);
		expect(() => addCsp(page('<link rel="stylesheet" href="/assets/index.css">'))).toThrow(
			'A stylesheet or module still loads from a file'
		);
		expect(() => addCsp(page('<link rel=modulepreload href="/assets/a.js">'))).toThrow(
			'A stylesheet or module still loads from a file'
		);
		expect(() => addCsp(page('<link rel="alternate Stylesheet" href="b.css">'))).toThrow(
			'A stylesheet or module still loads from a file'
		);
		expect(() => addCsp(page('<script src></script>'))).toThrow('A script still loads from a file');
		expect(() => addCsp(page('<style> </style>'))).toThrow('A <style> is empty');
	});

	it('passes links that load nothing the page runs, and empty elements that hold no code', () => {
		expect(
			addCsp(page('<link rel="icon" href="data:," /><title></title><script>x()</script>'))
		).toContain('Content-Security-Policy');
	});

	it('fails on a script the browser would read past its first closing tag', () => {
		expect(() => addCsp(page('<script>"<!--<script>"</script>"-->"</script>'))).toThrow(
			'A script holds <!-- followed by <script'
		);
	});
});
