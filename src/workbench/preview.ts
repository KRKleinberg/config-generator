import { detectDialect, dialects } from '../engine/dialect.ts';
import { renderConfig } from '../engine/render.ts';
import { compileSyntax, defaultOutputSettings, markerLeader } from '../engine/syntax.ts';
import { normalizeLineEndings } from '../engine/text.ts';

/**
 * The config a template renders before any value is filled, for the platform the template points to.
 * A template that points to no platform clearly renders as Generic.
 */
export function previewConfig(text: string): string {
	const template = normalizeLineEndings(text);
	const dialect = dialects[detectDialect(template) ?? 'generic'];
	const syntax = compileSyntax(dialect, defaultOutputSettings, markerLeader(template));
	return renderConfig(template, new Map(), syntax).config;
}
