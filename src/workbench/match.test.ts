import { describe, expect, it } from 'vitest';
import { fuzzyMatch, highlight } from './match.ts';

describe('fuzzyMatch', () => {
	it('matches the query as one run where it appears whole, ignoring case', () => {
		expect(fuzzyMatch('panel', 'View: Toggle Panel')).toEqual([13, 14, 15, 16, 17]);
		expect(fuzzyMatch('toggle p', 'View: Toggle Panel')).toEqual([6, 7, 8, 9, 10, 11, 12, 13]);
	});

	it('otherwise matches letter by letter, in order, skipping spaces', () => {
		expect(fuzzyMatch('tpsb', 'View: Toggle Primary Side Bar')).toEqual([6, 13, 21, 26]);
		expect(fuzzyMatch('t side', 'View: Toggle Primary Side Bar')).toEqual([6, 21, 22, 23, 24]);
	});

	it('matches everything with an empty query', () => {
		expect(fuzzyMatch('', 'View: Toggle Panel')).toEqual([]);
		expect(fuzzyMatch('  ', 'View: Toggle Panel')).toEqual([]);
	});

	it('finds nothing when a letter is missing or out of order', () => {
		expect(fuzzyMatch('panelx', 'View: Toggle Panel')).toBeNull();
		expect(fuzzyMatch('pt', 'View: Toggle Panel')).toBeNull();
	});
});

describe('highlight', () => {
	it('cuts text into matched and unmatched runs', () => {
		expect(highlight('Toggle Panel', [0, 7, 8])).toEqual([
			{ text: 'T', matched: true },
			{ text: 'oggle ', matched: false },
			{ text: 'Pa', matched: true },
			{ text: 'nel', matched: false }
		]);
		expect(highlight('Panel', [])).toEqual([{ text: 'Panel', matched: false }]);
	});
});
