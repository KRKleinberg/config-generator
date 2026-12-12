import { everyMatch } from './text.ts';

// Private use: never in a config, and neither whitespace nor a word character. Index digits are
// moved into the same block, so no banner delimiter or command pattern matches inside a token.
export const TOKEN_MARK = '\u{E000}';
const ZERO = 0xe001;

export const TOKEN_RE = /\u{E000}([\u{E001}-\u{E00A}]+)\u{E000}/u;

export function token(index: number): string {
	const digits = String(index).replace(/\d/g, (digit) => String.fromCharCode(ZERO + Number(digit)));
	return TOKEN_MARK + digits + TOKEN_MARK;
}

export function restoreTokens(text: string, values: readonly string[]): string {
	return text.replace(everyMatch(TOKEN_RE), (_token: string, digits: string) => {
		const index = digits.replace(/./gu, (digit) => String(digit.charCodeAt(0) - ZERO));
		return values[Number(index)] ?? '';
	});
}
