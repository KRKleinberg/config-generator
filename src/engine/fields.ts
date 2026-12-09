export type FieldTypeId = 'int' | 'ipv4' | 'mask' | 'wildcard' | 'vlan' | 'hostname';

export type Range = readonly [low: number, high: number];

export interface FieldType {
	readonly numeric: boolean;
	readonly bounds: Range | null;
	readonly test: (value: string) => boolean;
	readonly error: string;
}

export interface FieldRules {
	readonly type: FieldTypeId | null;
	readonly range: Range | null;
	readonly regex: RegExp | null;
	readonly error: string | null;
	readonly choices: readonly string[] | null;
}

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`^(?:${OCTET}\\.){3}${OCTET}$`);
const DIGITS_RE = /^\d+$/;
const VLAN_IDS: Range = [1, 4094];

function ipv4Bits(address: string): number {
	return address.split('.').reduce((bits, octet) => bits * 256 + Number(octet), 0);
}

// True for 0...01...1; the bitwise and wraps through int32, so all 32 ones count too.
function lowOnes(bits: number): boolean {
	return ((bits + 1) & bits) === 0;
}

function inside(value: number, [low, high]: Range): boolean {
	return value >= low && value <= high;
}

export const fieldTypes: Readonly<Record<FieldTypeId, FieldType>> = {
	int: {
		numeric: true,
		bounds: null,
		test: (value) => DIGITS_RE.test(value),
		error: 'Enter a whole number'
	},
	ipv4: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value),
		error: 'Enter an IPv4 address such as 10.0.0.1'
	},
	mask: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value) && lowOnes(~ipv4Bits(value) >>> 0),
		error: 'Enter a subnet mask such as 255.255.255.0'
	},
	wildcard: {
		numeric: false,
		bounds: null,
		test: (value) => IPV4_RE.test(value) && lowOnes(ipv4Bits(value)),
		error: 'Enter a wildcard mask such as 0.0.0.255'
	},
	vlan: {
		numeric: true,
		bounds: VLAN_IDS,
		test: (value) => DIGITS_RE.test(value) && inside(Number(value), VLAN_IDS),
		error: 'Enter a VLAN from 1 to 4094'
	},
	hostname: {
		numeric: false,
		bounds: null,
		test: (value) => /^[A-Za-z](?:[\w-]{0,61}[A-Za-z0-9])?$/.test(value),
		error:
			'Letters, digits, hyphens and underscores; start with a letter and end with a letter or digit, 63 at most'
	}
};

function rangeError(type: FieldTypeId | null, [low, high]: Range): string {
	return `Enter a ${type === 'vlan' ? 'VLAN' : 'number'} from ${String(low)} to ${String(high)}`;
}

export function fieldError(value: string, rules: FieldRules): string | null {
	const text = value.trim();
	// A dropdown can only hold its own options, so type, range and regex don't apply.
	if (text === '' || rules.choices !== null) return null;
	const { type, range, regex, error } = rules;
	if (type !== null && !fieldTypes[type].test(text)) {
		return error ?? (range ? rangeError(type, range) : fieldTypes[type].error);
	}
	if (range && !inside(Number(text), range)) return error ?? rangeError(type, range);
	if (regex && !regex.test(text)) return error ?? 'Invalid format';
	return null;
}
