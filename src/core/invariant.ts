export class InvariantError extends Error {
	override name = 'InvariantError';
}

export function invariant(condition: unknown, message: string): asserts condition {
	if (!condition) throw new InvariantError(message);
}

export function unreachable(value: never): never {
	throw new InvariantError(`Unreachable value: ${String(value)}`);
}
