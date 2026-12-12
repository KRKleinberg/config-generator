import { ESLint } from 'eslint';
import path from 'node:path';
import { expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const bans = new Set([
	'app/own-window',
	'no-restricted-globals',
	'no-restricted-properties',
	'no-restricted-syntax'
]);
const eslint = new ESLint({ cwd: root });
// Type-aware linting builds the TypeScript program first, which takes a few seconds.
const timeout = 60_000;

// Lints the lines as app code, and lists each ban they break by line number.
async function bansBroken(lines: readonly string[]) {
	const [result] = await eslint.lintText(lines.join('\n'), {
		filePath: path.join(root, 'src/main.ts')
	});
	const messages = result?.messages ?? [];
	const fatal = messages.find((message) => message.fatal);
	if (fatal) throw new Error(`Line ${String(fatal.line)}: ${fatal.message}`);
	return messages
		.filter(({ ruleId }) => ruleId !== null && bans.has(ruleId))
		.map(({ line, ruleId }) => `${String(line)} ${String(ruleId)}`);
}

it(
	'bans the network, storage, workers and HTML strings however they are reached',
	{ timeout },
	async () => {
		// Each line with the bans it breaks, in the order they appear on the line.
		const cases: [code: string, ...rules: string[]][] = [
			["void fetch('x');", 'no-restricted-globals'],
			["void window.fetch('x');", 'no-restricted-properties'],
			["void globalThis.fetch('x');", 'no-restricted-properties'],
			['const { fetch: get } = self; void get;', 'no-restricted-properties', 'app/own-window'],
			[
				"const global = window; void global.fetch('x');",
				'app/own-window',
				'no-restricted-properties'
			],
			["window.navigator.sendBeacon('x');", 'no-restricted-properties'],
			['void new RTCPeerConnection();', 'no-restricted-globals'],
			["void new WebTransport('x');", 'no-restricted-globals'],
			["window.open('x');", 'app/own-window'],
			['void open;', 'no-restricted-globals'],
			['void window.document.cookie;', 'no-restricted-properties'],
			['void window.cookieStore;', 'no-restricted-properties'],
			['void window.navigator.storage;', 'no-restricted-properties'],
			["void new Worker('x');", 'no-restricted-globals'],
			['void navigator.serviceWorker;', 'no-restricted-properties'],
			["document.body.setHTMLUnsafe('x');", 'no-restricted-properties'],
			["void document.createRange().createContextualFragment('x');", 'no-restricted-properties'],
			["void new DOMParser().parseFromString('x', 'text/html');", 'no-restricted-properties'],
			["Object.assign(document.body, { innerHTML: 'x' });", 'no-restricted-syntax'],
			["Object.assign(document.body, { 'outerHTML': 'x' });", 'no-restricted-syntax'],
			["document.createElement('iframe').srcdoc = 'x';", 'no-restricted-properties'],
			["void Document.parseHTMLUnsafe('x');", 'no-restricted-properties'],
			["document.write('x');", 'no-restricted-properties'],
			["window.document.write('x');", 'no-restricted-syntax'],
			['self.document.open();', 'no-restricted-syntax'],
			["document.body.ownerDocument.writeln('x');", 'no-restricted-syntax'],
			["top?.open('x');", 'no-restricted-globals'],
			["void fetchLater('x');", 'no-restricted-globals'],
			["location.href = 'x';", 'no-restricted-globals'],
			["window.location.assign('x');", 'app/own-window'],
			["document.location = 'x';", 'no-restricted-properties'],
			["document.body.ownerDocument.location.replace('x');", 'no-restricted-syntax'],
			["window.top.location = 'x';", 'app/own-window'],
			["self.window.location.href = 'x';", 'no-restricted-syntax'],
			["globalThis.parent.open('x');", 'app/own-window'],
			["window.window.open('x');", 'no-restricted-syntax'],
			["document.defaultView?.open('x');", 'no-restricted-syntax'],
			["document.defaultView?.location.assign('x');", 'no-restricted-syntax'],
			["void navigation.navigate('x');", 'no-restricted-globals'],
			["void window.navigation.navigate('x');", 'app/own-window'],
			["const w1 = window; w1.open('x');", 'app/own-window'],
			["const g1 = globalThis; void g1.navigation.navigate('x');", 'app/own-window'],
			["const s1 = self; s1.location.href = 'x';", 'app/own-window'],
			['const typed: Window = window;', 'app/own-window'],
			["(window as Window).open('x');", 'app/own-window'],
			['const { window: w2 } = globalThis;', 'app/own-window'],
			['const view = document.defaultView;', 'no-restricted-syntax'],
			['const outer = window.top;', 'app/own-window'],
			["parent.postMessage('x', '*');", 'no-restricted-globals'],
			['void frames.length;', 'no-restricted-globals'],
			["window.frames.location = 'x';", 'app/own-window'],
			["document.createElement('iframe').contentWindow?.open('x');", 'no-restricted-syntax'],
			["const w3 = globalThis['window']; w3.open('x');", 'app/own-window'],
			["window['top'].location.href = 'x';", 'app/own-window'],
			["const key = 'fetch'; void self[key];", 'app/own-window']
		];

		expect(await bansBroken(cases.map(([code]) => code))).toEqual(
			cases.flatMap(([, ...rules], index) => rules.map((rule) => `${String(index + 1)} ${rule}`))
		);
	}
);

it(
	'leaves open and location on other objects, trees and window members alone',
	{ timeout },
	async () => {
		expect(
			await bansBroken([
				"const dialog = document.createElement('dialog');",
				'dialog.open = true;',
				'const { open } = dialog;',
				'dialog.toggleAttribute(String(open));',
				"const problem = { location: { file: 'x' } };",
				'const { location } = problem;',
				'void problem.location.file, location;',
				'const node = { parent: { open: true, top: { location: problem.location } } };',
				'void node.parent.open, node.parent.top.location;',
				'const { parent: up } = node;',
				'void up.top, node.parent;',
				"window.addEventListener('resize', () => undefined);",
				'void globalThis.structuredClone, self.innerWidth;',
				'interface Frame { window: number; self(): void }',
				'class Panel { window = 0; self(): void {} }',
				'void ({} as Frame), Panel;',
				'const clip = { frames: [1], self: 2 };',
				'const { frames: shown } = clip;',
				'void clip.frames.length, clip.self, shown;',
				'{ const self = 3; void self.toFixed(); }',
				'{ const self = { open: () => undefined }; self.open(); }',
				'const count = (self: number, window: number) => self + window;',
				'{ const top = [node].at(-1); void top?.parent.open, count; }',
				"{ const parent = { location: 'x', open: () => undefined }; void parent.location; parent.open(); }",
				'{ const opener = node.parent; void opener.open; }'
			])
		).toEqual([]);
	}
);

it('bans declared globals, which would hide the real ones from the bans', { timeout }, async () => {
	expect(
		await bansBroken([
			'declare const self: { open: (url: string) => void };',
			"self.open('x');",
			'declare function open(url: string): void;',
			'declare let fetch: (url: string) => void;',
			"fetch('x');",
			'declare class Worker {}',
			'declare enum Storage {}',
			'declare namespace window { function open(url: string): void; }',
			"window.open('x');",
			'declare module top { const location: string; }',
			"declare module 'x' { const y: number; }",
			'declare global { var parent: { open(url: string): void }; }',
			"parent.open('x');",
			'function twice(text: string): string;',
			'function twice(text: string) { return text + text; }',
			"void twice('x');"
		])
	).toEqual([
		'1 no-restricted-syntax',
		'3 no-restricted-syntax',
		'4 no-restricted-syntax',
		'6 no-restricted-syntax',
		'7 no-restricted-syntax',
		'8 no-restricted-syntax',
		'10 no-restricted-syntax',
		'13 no-restricted-globals'
	]);
});

it('fails on code that does not parse', { timeout }, async () => {
	await expect(bansBroken(['void (;'])).rejects.toThrow('Line 1:');
});
