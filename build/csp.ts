import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

function hashes(html: string, tag: 'script' | 'style'): string {
	// Ends at the first closing tag, as the HTML parser does.
	const pattern = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g');
	const sources = [...html.matchAll(pattern)].map(
		([, body = '']) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`
	);
	return sources.length > 0 ? sources.join(' ') : "'none'";
}

export function contentSecurityPolicy(html: string): string {
	return [
		"default-src 'none'",
		`script-src ${hashes(html, 'script')}`,
		`style-src ${hashes(html, 'style')}`,
		"base-uri 'none'",
		"form-action 'none'",
		"require-trusted-types-for 'script'",
		// Svelte's own policy for building its templates; no other policy can be created.
		'trusted-types svelte-trusted-html'
	].join('; ');
}

export function addCsp(html: string): string {
	if (!html.includes('<head>')) throw new Error('No <head> to add the CSP to');
	const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(html)}" />`;
	// A CSP meta tag covers only what comes after it, so it goes first in the head.
	return html.replace('<head>', `<head>\n\t\t${meta}`);
}

export function csp(): Plugin {
	return {
		name: 'csp',
		apply: 'build',
		// After vite-plugin-singlefile has inlined the bundle.
		enforce: 'post',
		generateBundle: {
			order: 'post',
			handler(_options, bundle) {
				for (const file of Object.values(bundle)) {
					if (file.type !== 'asset' || !file.fileName.endsWith('.html')) continue;
					if (typeof file.source !== 'string') this.error(`${file.fileName} is not text`);
					file.source = addCsp(file.source);
				}
			}
		}
	};
}
