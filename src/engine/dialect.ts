export type DialectId = 'ios' | 'nxos' | 'eos' | 'junos' | 'generic';

export interface BannerGrammar {
	readonly start: RegExp;
	readonly delimiter: string | null;
}

export interface Dialect {
	readonly id: DialectId;
	readonly label: string;
	readonly short: string;
	readonly experimental: boolean;
	readonly generic: boolean;
	readonly comment: '!' | '#';
	readonly indent: number;
	readonly descriptionMax: number;
	readonly freeform: RegExp;
	readonly banner: BannerGrammar | null;
}

const iosBanner: BannerGrammar = {
	start:
		/^\s*(?:banner\s+[\w-]+|vacant-message|refuse-message|aaa\s+authentication\s+(?:banner|fail-message))\s+(\S)/,
	delimiter: null
};

const iosFreeform =
	/^\s*(?:description|(?:\d+\s+)?remark|password|key-string|key\s|enable\s|username\s|snmp-server\s+(?:contact|location|user\s)|tacacs-server\s+key|radius-server\s+key|server-private\s|crypto\s+isakmp\s+key|pre-shared-key|ntp\s+authentication-key|ip\s+ospf\s+(?:authentication-key|message-digest-key)|standby\s+\d+\s+authentication|vrrp\s+\d+\s+authentication|neighbor\s+\S+\s+password|access-list\s+\d+\s+remark)\b/i;

const junosFreeform =
	/\b(?:description|message|announcement|authentication-key|pre-shared-key|encrypted-password|plain-text-password|secret|key|community)\s/i;

export const dialects: Readonly<Record<DialectId, Dialect>> = {
	ios: {
		id: 'ios',
		label: 'Cisco IOS / IOS XE',
		short: 'IOS XE',
		experimental: false,
		generic: false,
		comment: '!',
		indent: 1,
		descriptionMax: 240,
		freeform: iosFreeform,
		banner: iosBanner
	},
	nxos: {
		id: 'nxos',
		label: 'Cisco NX-OS',
		short: 'NX-OS',
		experimental: true,
		generic: false,
		comment: '!',
		indent: 2,
		descriptionMax: 254,
		freeform: iosFreeform,
		banner: iosBanner
	},
	eos: {
		id: 'eos',
		label: 'Arista EOS',
		short: 'EOS',
		experimental: true,
		generic: false,
		comment: '!',
		indent: 3,
		descriptionMax: 240,
		freeform: iosFreeform,
		banner: { start: /^\s*banner\s+(?:motd|login)\s*$/i, delimiter: 'EOF' }
	},
	junos: {
		id: 'junos',
		label: 'Juniper Junos',
		short: 'Junos',
		experimental: true,
		generic: false,
		comment: '#',
		indent: 4,
		descriptionMax: 255,
		freeform: junosFreeform,
		banner: null
	},
	generic: {
		id: 'generic',
		label: 'Generic, no platform rules',
		short: 'Generic',
		experimental: false,
		generic: true,
		comment: '!',
		indent: 4,
		descriptionMax: Number.POSITIVE_INFINITY,
		freeform: /(?!)/,
		banner: null
	}
};
