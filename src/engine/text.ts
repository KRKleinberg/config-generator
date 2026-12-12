/**
 * Text with every line break as `\n`, the form the engine's functions expect. Text read from a file
 * or a saved session goes through this first, since Windows tools save `\r\n`.
 */
export function normalizeLineEndings(text: string): string {
	return text.replace(/\r\n?/g, '\n');
}

/**
 * A copy of a shared regex with the g flag, for replace, match and matchAll. Shared regexes carry
 * no g flag, so their .test() and .exec() never depend on an earlier call.
 */
export function everyMatch(regex: RegExp): RegExp {
	return new RegExp(regex, regex.global ? regex.flags : `${regex.flags}g`);
}
