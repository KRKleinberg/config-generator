import { describe, expect, it } from 'vitest';
import { dialects } from './dialect.ts';

describe('dialects', () => {
	it('keys each dialect by its own id', () => {
		for (const [id, dialect] of Object.entries(dialects)) expect(dialect.id).toBe(id);
	});

	it('treats IOS free-form lines as data', () => {
		const { freeform } = dialects.ios;

		expect(freeform.test(' description Uplink ! to core')).toBe(true);
		expect(freeform.test('username admin secret x')).toBe(true);
		expect(freeform.test('hostname sw1')).toBe(false);
	});

	it('captures the IOS banner delimiter from the opening line', () => {
		expect(dialects.ios.banner?.start.exec('banner motd ^')?.[1]).toBe('^');
	});

	it('closes EOS banners on a fixed EOF line', () => {
		expect(dialects.eos.banner).toMatchObject({ delimiter: 'EOF' });
		expect(dialects.eos.banner?.start.test('banner motd')).toBe(true);
	});

	it('gives Generic no platform rules', () => {
		const { generic } = dialects;

		expect(generic.freeform.test('description x')).toBe(false);
		expect(generic.banner).toBeNull();
		expect(generic.descriptionMax).toBe(Number.POSITIVE_INFINITY);
	});
});
