import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'vite';

// The minified file is the one to use; the readable one is the same build for review.
const releases = [
	{ name: 'config-generator.html', minify: true },
	{ name: 'config-generator-readable.html', minify: false }
];

async function page(minify: boolean): Promise<string> {
	const result = await build({ logLevel: 'warn', build: { minify, write: false } });
	const output = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
		'output' in bundle ? bundle.output : []
	);
	const html = output.find((file) => file.fileName === 'index.html');
	if (html?.type !== 'asset' || typeof html.source !== 'string') {
		throw new Error('The build made no index.html');
	}
	return html.source;
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
const sums: string[] = [];
for (const { name, minify } of releases) {
	const html = await page(minify);
	await writeFile(`dist/${name}`, html);
	sums.push(`${createHash('sha256').update(html).digest('hex')}  ${name}\n`);
}
await writeFile('dist/SHA256SUMS', sums.join(''));
