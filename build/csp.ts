import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

interface Element {
	tag: string;
	start: number;
	end: number;
	attributes: Map<string, string>;
	body: string;
}

// A start tag's attributes run to the first > outside quotes.
const ATTRIBUTES_RE = /(?:[^>"']|"[^"]*"|'[^']*')*>/y;
// One attribute, with or without a value, after the spaces or slashes before it.
const ATTRIBUTE_RE = /[\s/]*([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;

// A start tag's attributes in order, by lowercase name; the first of a repeated name counts.
function attributesOf(text: string): Map<string, string> {
	const attributes = new Map<string, string>();
	ATTRIBUTE_RE.lastIndex = 0;
	for (let match = ATTRIBUTE_RE.exec(text); match !== null; match = ATTRIBUTE_RE.exec(text)) {
		const [, name = '', double, single, bare] = match;
		const key = name.toLowerCase();
		if (!attributes.has(key)) attributes.set(key, double ?? single ?? bare ?? '');
	}
	return attributes;
}

// Elements whose text holds no tags, as the browser reads them with scripts on.
const RAW_TEXT = new Set([
	'script',
	'style',
	'title',
	'textarea',
	'xmp',
	'iframe',
	'noembed',
	'noframes',
	'noscript'
]);

/**
 * The page's elements in the order the browser parses them, each with its text. Comments, and the
 * text inside raw-text elements such as script, style and title, hold no tags; that text ends at the
 * first closing tag of the element's name, in any case. Unusual markup it could misread, such as a
 * comment closed by `--!>`, fails the build or leaves scripts and styles without hashes, so they stay
 * blocked.
 */
function elementsOf(html: string): Element[] {
	const elements: Element[] = [];
	const open = /<!--|<([a-z][^\s/>]*)/gi;
	for (let match = open.exec(html); match !== null; match = open.exec(html)) {
		const [text, name] = match;
		if (name === undefined) {
			const end = html.indexOf('-->', match.index + text.length);
			if (end === -1) throw new Error('A comment is never closed');
			open.lastIndex = end + '-->'.length;
			continue;
		}
		const tag = name.toLowerCase();
		ATTRIBUTES_RE.lastIndex = open.lastIndex;
		if (ATTRIBUTES_RE.exec(html) === null) throw new Error(`A <${tag}> tag is never closed`);
		const attributes = attributesOf(html.slice(open.lastIndex, ATTRIBUTES_RE.lastIndex - 1));
		open.lastIndex = ATTRIBUTES_RE.lastIndex;
		const element = { tag, start: match.index, end: open.lastIndex, attributes, body: '' };
		elements.push(element);
		if (!RAW_TEXT.has(tag)) continue;
		const close = new RegExp(`</${tag}(?=[\\s/>])`, 'gi');
		close.lastIndex = open.lastIndex;
		const closing = close.exec(html);
		if (closing === null) throw new Error(`A <${tag}> element is never closed`);
		element.body = html.slice(open.lastIndex, closing.index);
		open.lastIndex = closing.index + closing[0].length;
	}
	return elements;
}

function hashes(elements: readonly Element[], tag: 'script' | 'style'): string {
	const sources = elements
		.filter((element) => element.tag === tag)
		.map(({ body }) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`);
	return sources.length > 0 ? sources.join(' ') : "'none'";
}

export function contentSecurityPolicy(html: string): string {
	const elements = elementsOf(html);
	return [
		"default-src 'none'",
		`script-src ${hashes(elements, 'script')}`,
		`style-src ${hashes(elements, 'style')}`,
		// The icons are inlined; data: URLs can't run script or reach the network.
		'img-src data:',
		"base-uri 'none'",
		"form-action 'none'",
		"require-trusted-types-for 'script'",
		// Svelte's own policy for building its templates; no other policy can be created.
		'trusted-types svelte-trusted-html'
	].join('; ');
}

// Under this policy a page that still loads its bundle from files stays blank.
function checkInlined(elements: readonly Element[]) {
	for (const { tag, attributes, body } of elements) {
		if (tag === 'link') {
			const rel = attributes.get('rel')?.toLowerCase().split(/\s+/) ?? [];
			if (rel.includes('stylesheet') || rel.includes('modulepreload')) {
				throw new Error('A stylesheet or module still loads from a file');
			}
		} else if (tag === 'script' && attributes.has('src')) {
			throw new Error('A script still loads from a file');
		} else if ((tag === 'script' || tag === 'style') && body.trim() === '') {
			throw new Error(`A <${tag}> is empty`);
		} else if (tag === 'script' && /<!--[\s\S]*<script[\s/>]/i.test(body)) {
			// The browser then reads the script past its first closing tag, so its hash would differ.
			throw new Error('A script holds <!-- followed by <script');
		}
	}
}

export function addCsp(html: string): string {
	const elements = elementsOf(html);
	const charset = elements.find(
		({ tag, attributes }) => tag === 'meta' && attributes.has('charset')
	);
	if (charset === undefined) throw new Error('No <meta charset> to add the CSP after');
	// A CSP meta tag covers only what comes after it, and the browser ignores one outside <head>.
	if (
		elements.some(({ tag, start }) => start < charset.start && tag !== 'html' && tag !== 'head')
	) {
		throw new Error('Only <html> and <head> may come before <meta charset>');
	}
	if (Buffer.byteLength(html.slice(0, charset.end)) > 1024) {
		throw new Error('<meta charset> ends past the first 1,024 bytes');
	}
	checkInlined(elements);
	const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(html)}" />`;
	// The charset has to sit in the first 1,024 bytes, so the policy goes right after it.
	return `${html.slice(0, charset.end)}\n\t\t${meta}${html.slice(charset.end)}`;
}

export function csp(): Plugin {
	return {
		name: 'csp',
		apply: 'build',
		// After vite-plugin-singlefile has inlined the bundle; addCsp fails the build otherwise.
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
