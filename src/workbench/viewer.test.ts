import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { hangingIndentColumns, keyboardPosition, selectLines } from './viewer.ts';

// Lines start at 0, 4, 8, 14 (blank) and 15; the text ends at 19.
const doc = 'one\ntwo\nthree\n\nfive';

function state(anchor: number, head = anchor) {
	return EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });
}

function press(anchor: number, head: number, direction: 1 | -1) {
	const range = selectLines(state(anchor, head), direction);
	return [range.anchor, range.head];
}

describe('selectLines', () => {
	it('first selects the line the keyboard is on, with its line break', () => {
		expect(press(5, 5, 1)).toEqual([4, 8]);
		expect(press(5, 5, -1)).toEqual([8, 4]);
	});

	it('adds a line at the moving end with each further press', () => {
		expect(press(4, 8, 1)).toEqual([4, 14]);
		expect(press(4, 14, 1)).toEqual([4, 15]);
		expect(press(8, 4, -1)).toEqual([8, 0]);
	});

	it('drops a line when the moving end turns back', () => {
		expect(press(4, 14, -1)).toEqual([8, 4]);
		expect(press(8, 0, 1)).toEqual([4, 8]);
	});

	it('goes on past the line it started from', () => {
		expect(press(4, 8, -1)).toEqual([8, 0]);
		expect(press(8, 4, 1)).toEqual([4, 14]);
	});

	it('first widens a partial selection to the whole lines it touches', () => {
		expect(press(1, 9, 1)).toEqual([0, 14]);
		expect(press(9, 1, -1)).toEqual([14, 0]);
	});

	it('leaves out a line the selection only reaches the start of', () => {
		expect(press(1, 8, 1)).toEqual([0, 8]);
	});

	it('takes in the last line, which has no line break, and stops there', () => {
		expect(press(16, 16, 1)).toEqual([15, 19]);
		expect(press(15, 19, 1)).toEqual([15, 19]);
	});

	it('stops at the first line', () => {
		expect(press(1, 1, -1)).toEqual([4, 0]);
		expect(press(4, 0, -1)).toEqual([4, 0]);
	});
});

describe('keyboardPosition', () => {
	it('is the moving end of the selection', () => {
		expect(keyboardPosition(state(5))).toBe(5);
		expect(keyboardPosition(state(1, 6))).toBe(6);
		expect(keyboardPosition(state(8, 4))).toBe(4);
	});

	it('stays on the line a selection ends on when it ends at the start of the next', () => {
		expect(keyboardPosition(state(4, 8))).toBe(7);
	});
});

describe('hangingIndentColumns', () => {
	it('is the indent of the line in columns', () => {
		expect(hangingIndentColumns(' description Uplink', 4)).toBe(1);
		expect(hangingIndentColumns('\tdhcp4: true', 4)).toBe(4);
		expect(hangingIndentColumns(' \tdhcp4: true', 4)).toBe(4);
	});

	it('is 0 for an unindented or blank line', () => {
		expect(hangingIndentColumns('hostname', 4)).toBe(0);
		expect(hangingIndentColumns('   ', 4)).toBe(0);
		expect(hangingIndentColumns('', 4)).toBe(0);
	});
});
