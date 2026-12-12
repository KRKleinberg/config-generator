export class InvariantError extends Error {
	static {
		Object.defineProperty(this.prototype, 'name', {
			value: 'InvariantError',
			writable: true,
			configurable: true
		});
	}
}

export function invariant(condition: boolean, message: string): asserts condition {
	if (!condition) throw new InvariantError(message);
}

// Any value as text, including objects with no string form, such as Object.create(null), and
// proxies that throw on every read.
function describe(value: unknown): string {
	try {
		return String(value);
	} catch {
		try {
			return Object.prototype.toString.call(value);
		} catch {
			return '[object Object]';
		}
	}
}

export function unreachable(value: never): never {
	throw new InvariantError(`Unreachable value: ${describe(value)}`);
}
