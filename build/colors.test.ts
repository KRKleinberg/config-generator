import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const src = path.resolve(import.meta.dirname, '../src');
const tokens = path.join('styles', 'tokens.css');
const COLOR_RE = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;

it('sets colors only in the theme tokens', () => {
	const files = readdirSync(src, { encoding: 'utf8', recursive: true }).filter(
		(file) => /\.(?:css|svelte)$/.test(file) && file !== tokens
	);
	const colors = files.flatMap((file) =>
		[...readFileSync(path.join(src, file), 'utf8').matchAll(COLOR_RE)].map(
			([color]) => `${file}: ${color}`
		)
	);

	expect(colors).toEqual([]);
});
