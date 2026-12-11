/**
 * Where the letters of a query appear in text, ignoring case: as one run where the query appears
 * whole, else letter by letter in order, skipping spaces. Null when they don't all appear.
 */
export function fuzzyMatch(query: string, text: string): number[] | null {
	const lower = text.toLowerCase();
	const wanted = query.trim().toLowerCase();
	const whole = lower.indexOf(wanted);
	if (whole !== -1) return Array.from({ length: wanted.length }, (_, offset) => whole + offset);
	const found: number[] = [];
	let at = 0;
	for (const letter of wanted.replaceAll(' ', '')) {
		at = lower.indexOf(letter, at);
		if (at === -1) return null;
		found.push(at++);
	}
	return found;
}

export interface Segment {
	text: string;
	matched: boolean;
}

/** Text cut into runs of matched and unmatched characters. */
export function highlight(text: string, matched: readonly number[]): Segment[] {
	const segments: Segment[] = [];
	for (let index = 0; index < text.length; index++) {
		const isMatch = matched.includes(index);
		const last = segments.at(-1);
		if (last?.matched === isMatch) last.text += text.charAt(index);
		else segments.push({ text: text.charAt(index), matched: isMatch });
	}
	return segments;
}
