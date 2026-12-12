import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';

interface Emitted {
	fileName: string;
	type: 'asset' | 'chunk';
	source?: unknown;
}

/** The page the build made. The release is this one file, so any other file fails it. */
export function releasePage(output: readonly Emitted[]): string {
	const extra = output.filter(({ fileName }) => fileName !== 'index.html');
	if (extra.length > 0) {
		const names = extra.map(({ fileName }) => fileName).join(', ');
		throw new Error(`The build made files besides index.html: ${names}`);
	}
	const [html] = output;
	if (html?.type !== 'asset' || typeof html.source !== 'string') {
		throw new Error('The build made no index.html');
	}
	return html.source;
}

// The minified file is the one to use; the readable one is the same build for review.
const releases = [
	{ name: 'config-generator.html', minify: true },
	{ name: 'config-generator-readable.html', minify: false }
];

async function page(minify: boolean): Promise<string> {
	const result = await build({ logLevel: 'warn', build: { minify, write: false } });
	return releasePage(
		(Array.isArray(result) ? result : [result]).flatMap((bundle) =>
			'output' in bundle ? bundle.output : []
		)
	);
}

if (import.meta.main) {
	// Svelte's class names and the readable file's path comments depend on the working folder, so
	// the release builds from the project root wherever it starts.
	process.chdir(path.resolve(import.meta.dirname, '..'));
	await rm('dist', { recursive: true, force: true });
	await mkdir('dist');
	const sums: string[] = [];
	for (const { name, minify } of releases) {
		const html = await page(minify);
		await writeFile(`dist/${name}`, html);
		sums.push(`${createHash('sha256').update(html).digest('hex')}  ${name}\n`);
	}
	await writeFile('dist/SHA256SUMS', sums.join(''));
}
