export type Severity = 'error' | 'warning' | 'info';

/** Line and column are 1-based, as editors show them. */
export interface SourceLocation {
	readonly file: string;
	readonly line: number;
	readonly column: number;
}

export interface Problem {
	readonly severity: Severity;
	readonly code: string;
	readonly message: string;
	readonly location?: SourceLocation | undefined;
}

export function formatProblem({ severity, code, message, location }: Problem): string {
	const text = `${severity} ${code}: ${message}`;
	if (!location) return text;
	return `${location.file}:${String(location.line)}:${String(location.column)} - ${text}`;
}
