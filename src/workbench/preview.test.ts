import { describe, expect, it } from 'vitest';
import { previewConfig } from './preview.ts';

describe('previewConfig', () => {
	it('renders on the platform the template points to', () => {
		const template = [
			'hostname {{ HOSTNAME }}',
			'!',
			'interface GigabitEthernet1/0/1',
			' description Uplink',
			' switchport mode trunk',
			' no shutdown',
			'!',
			'line vty 0 4',
			' transport input ssh',
			'end'
		].join('\n');
		expect(previewConfig(template)).toBe(
			[
				'hostname {{ HOSTNAME }}',
				'!',
				'interface GigabitEthernet1/0/1',
				'description Uplink',
				'switchport mode trunk',
				'no shutdown',
				'!',
				'line vty 0 4',
				'transport input ssh',
				'end'
			].join('\n')
		);
	});

	it('renders a template that points to no platform as Generic', () => {
		const template = 'network:\n  version: 2\n  ethernets:\n    eno1:\n      dhcp4: true';
		expect(previewConfig(template)).toBe(template);
	});

	it('shows placeholders as written and leaves out blocks whose condition has no value', () => {
		const template = 'hostname {{ HOSTNAME }}\n{% if BACKUP %}\nbackup on\n{% endif %}\nend';
		expect(previewConfig(template)).toBe('hostname {{ HOSTNAME }}\nend');
	});

	it('reads any line endings', () => {
		expect(previewConfig('a\r\nb\rc')).toBe('a\nb\nc');
	});
});
