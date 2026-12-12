import { describe, expect, it } from 'vitest';
import { detectDialect, dialects } from './dialect.ts';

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

	it('sends an IOS keyword as written after any run of whitespace', () => {
		const { freeform } = dialects.ios;

		for (const line of [
			'enable  secret a ! b',
			'username  admin secret x',
			'username\tadmin secret x',
			' key  7 0822 ! x',
			'snmp-server user  u g v3',
			'server-private  10.0.0.1 key x',
			'10  remark a ! b'
		]) {
			expect(freeform.test(line), line).toBe(true);
		}
		expect(freeform.test('enable  ! x')).toBe(false);
	});

	it('reads an IOS key chain as a command, not a key', () => {
		const { freeform } = dialects.ios;

		expect(freeform.test('key chain OSPF ! area 0')).toBe(false);
		expect(freeform.test(' KEY  CHAIN x')).toBe(false);
		expect(freeform.test(' key 7 0822 ! x')).toBe(true);
		expect(freeform.test(' key Chain-Pass ! rotate')).toBe(true);
	});

	it('captures the IOS banner delimiter from the opening line', () => {
		expect(dialects.ios.banner?.start.exec('banner motd ^')?.[1]).toBe('^');
		expect(dialects.ios.banner?.start.exec(' BANNER MOTD ^C')?.[1]).toBe('^');
		expect(dialects.nxos.banner?.start.exec('Vacant-Message #')?.[1]).toBe('#');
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

describe('detectDialect', () => {
	it('picks the platform with a clear lead', () => {
		expect(detectDialect('interface GigabitEthernet1/0/1\n')).toBe('ios');
		expect(detectDialect('feature lacp\n')).toBe('nxos');
		expect(detectDialect('banner motd\nHello\nEOF\n')).toBe('eos');
		expect(detectDialect('BANNER MOTD\nHello\nEOF\n')).toBe('eos');
		expect(detectDialect('banner motd ! note\nHello\nEOF ! end\n')).toBe('eos');
		expect(detectDialect('set system host-name r1\n')).toBe('junos');
	});

	it('makes no guess without a clear lead', () => {
		expect(detectDialect('')).toBeNull();
		expect(detectDialect('mlag configuration\n')).toBeNull();
		expect(detectDialect('interface GigabitEthernet1/0/1\nfeature lacp\n')).toBeNull();
	});

	it('ignores comments', () => {
		expect(detectDialect('interface GigabitEthernet1/0/1\n! uplink to xe-0/0/1\n')).toBe('ios');
		expect(detectDialect('interface GigabitEthernet1/0/1\n description to xe-0/0/1\n')).toBe('ios');
		expect(detectDialect('interfaces {\n    xe-0/0/1 {\n')).toBe('junos');
		expect(
			detectDialect('aaa new-model\ndelete interfaces ge-0/0/1\nset system host-name r1\n')
		).toBe('junos');
		expect(
			detectDialect(
				'aaa new-model\ninterfaces {\n    interface-range r {\n        member ge-0/0/1;\n'
			)
		).toBe('junos');
		expect(detectDialect('{# feature lacp #}\n')).toBeNull();
	});
});
