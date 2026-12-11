/**
 * Text with every line break as `\n`, the form the engine's functions expect. Text read from a file
 * or a saved session goes through this first, since Windows tools save `\r\n`.
 */
export function normalizeLineEndings(text: string): string {
	return text.replace(/\r\n?/g, '\n');
}
