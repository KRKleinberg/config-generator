import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from './log.ts';

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe('log', () => {
	it('forwards each level to the matching console method', () => {
		const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		log.info('opened', 3);
		log.warn('slow');
		log.error('failed', { code: 'x' });

		expect(info).toHaveBeenCalledWith('opened', 3);
		expect(warn).toHaveBeenCalledWith('slow');
		expect(error).toHaveBeenCalledWith('failed', { code: 'x' });
	});

	it('writes debug output in development', () => {
		vi.stubEnv('DEV', true);
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

		log.debug('state', 1);

		expect(debug).toHaveBeenCalledWith('state', 1);
	});

	it('drops debug output outside development', () => {
		vi.stubEnv('DEV', false);
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

		log.debug('state');

		expect(debug).not.toHaveBeenCalled();
	});
});
