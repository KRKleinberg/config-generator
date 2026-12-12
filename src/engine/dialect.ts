import { stripComments } from './template.ts';

export type DialectId = 'ios' | 'nxos' | 'eos' | 'junos' | 'generic';

export interface BannerGrammar {
	readonly start: RegExp;
	/** A closing line, or null when the first character after the command is the delimiter. */
	readonly delimiter: string | null;
}

/** A pattern only this platform's configs contain, and how much it counts. */
export interface Sign {
	readonly pattern: RegExp;
	readonly weight: number;
}

export interface Dialect {
	readonly id: DialectId;
	readonly label: string;
	readonly short: string;
	/** Not tested on a device yet. */
	readonly experimental: boolean;
	readonly generic: boolean;
	readonly comment: '!' | '#';
	/** Spaces per level in the platform's running config. */
	readonly indent: number;
	readonly descriptionMax: number;
	/** Commands where a mid-line leader is text, such as descriptions and keys. */
	readonly freeform: RegExp;
	readonly banner: BannerGrammar | null;
	readonly signs: readonly Sign[];
}

const iosBanner: BannerGrammar = {
	start:
		/^\s*(?:banner\s+[\w-]+|vacant-message|refuse-message|aaa\s+authentication\s+(?:banner|fail-message))\s+(\S)/i,
	delimiter: null
};

// A key chain is named, not keyed, so its inline comment goes like any other.
const iosFreeform =
	/^\s*(?:description|(?:\d+\s+)?remark|password|key-string|key\s+(?!chain\s)|enable\s+|username\s+|snmp-server\s+(?:contact|location|user\s+)|tacacs-server\s+key|radius-server\s+key|server-private\s+|crypto\s+isakmp\s+key|pre-shared-key|ntp\s+authentication-key|ip\s+ospf\s+(?:authentication-key|message-digest-key)|standby\s+\d+\s+authentication|vrrp\s+\d+\s+authentication|neighbor\s+\S+\s+password|access-list\s+\d+\s+remark)\b/i;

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
		banner: iosBanner,
		signs: [
			{
				pattern:
					/^\s*interface\s+(?:Gigabit|TenGigabit|FastEthernet|TwoGigabit|FiveGigabit|TwentyFiveGig|FortyGigabit|FiftyGig|HundredGig|FourHundredGig)/im,
				weight: 4
			},
			{
				pattern:
					/^\s*(?:service\s+password-encryption|enable\s+secret|ip\s+domain[- ]name|boot\s+system)\b/m,
				weight: 2
			},
			{ pattern: /^\s*(?:enable|username)\s.*\balgorithm-type\s/m, weight: 2 },
			{ pattern: /^\s*aaa\s+new-model\b/m, weight: 2 },
			{ pattern: /^\s*interface\s+range\b/m, weight: 2 },
			{ pattern: /^\s*spanning-tree\s+portfast\b/m, weight: 1 }
		]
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
		banner: iosBanner,
		signs: [
			{ pattern: /^\s*feature\s+\w+/m, weight: 4 },
			{ pattern: /^\s*(?:vpc\s+domain|vrf\s+context|fex\s+\d+|boot\s+nxos)\b/m, weight: 4 },
			{ pattern: /^\s*interface\s+Ethernet\d+\/\d+/m, weight: 2 }
		]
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
		banner: { start: /^\s*banner\s+(?:motd|login)\s*$/i, delimiter: 'EOF' },
		signs: [
			// The opening and closing lines are read without their comments, as they are sent.
			{
				pattern:
					/^\s*banner\s+\w+(?:[^\S\n]+![^\n]*|[^\S\n]*)\n[\s\S]*?^\s*EOF(?:[^\S\n]+![^\n]*|[^\S\n]*)$/im,
				weight: 4
			},
			{
				pattern: /^\s*(?:mlag\s+configuration|daemon\s+\w+|management\s+api|event-handler)\b/m,
				weight: 3
			},
			{ pattern: /^\s*interface\s+Ethernet\d+(?![/\d])/m, weight: 2 }
		]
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
		banner: null,
		signs: [
			{
				pattern:
					/^\s*set\s+(?:system|interfaces|protocols|vlans|firewall|routing-options|security)\b/m,
				weight: 4
			},
			{ pattern: /^\s*(?:interfaces|protocols|system|routing-options)\s*\{/m, weight: 4 },
			{ pattern: /\b(?:ge|xe|et)-\d+\/\d+\/\d+/, weight: 3 },
			{ pattern: /\bunit\s+\d+\s+family\b/, weight: 2 }
		]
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
		// Never matches.
		freeform: /(?!)/,
		banner: null,
		signs: []
	}
};

/** A guess needs a clear lead, or the platform stays as chosen. */
export function detectDialect(template: string): DialectId | null {
	// Comments can quote other platforms, so only config lines count.
	const config = stripComments(template).replace(/^[^\S\n]*[!#].*\n?/gm, '');
	const [best, next] = Object.values(dialects)
		.map(({ id, signs }) => ({
			id,
			score: signs.reduce(
				(sum, { pattern, weight }) => sum + (pattern.test(config) ? weight : 0),
				0
			)
		}))
		.sort((a, b) => b.score - a.score);
	return best && next && best.score >= 4 && best.score - next.score >= 3 ? best.id : null;
}
