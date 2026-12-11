import { describe, expect, it } from 'vitest';
import { findMnemonic, mnemonic } from './menus.ts';

describe('mnemonic', () => {
	it('splits a label around the letter after &', () => {
		expect(mnemonic('&View')).toEqual({ before: '', key: 'V', after: 'iew' });
		expect(mnemonic('P&anel')).toEqual({ before: 'P', key: 'a', after: 'nel' });
		expect(mnemonic('Pane&l')).toEqual({ before: 'Pane', key: 'l', after: '' });
	});

	it('leaves a label without & whole', () => {
		expect(mnemonic('Panel')).toEqual({ before: 'Panel', key: '', after: '' });
	});
});

describe('findMnemonic', () => {
	const labels = ['&Command Palette...', '&Primary Side Bar', 'P&anel', 'Status Bar'];

	it('finds the label a letter picks, ignoring case', () => {
		expect(findMnemonic(labels, 'P')).toBe(1);
		expect(findMnemonic(labels, 'a')).toBe(2);
		expect(findMnemonic(labels, 'c')).toBe(0);
	});

	it('finds nothing for a letter no label has', () => {
		expect(findMnemonic(labels, 'S')).toBe(-1);
		expect(findMnemonic(labels, 'Enter')).toBe(-1);
	});
});
