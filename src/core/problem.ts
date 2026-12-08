export type Severity = 'error' | 'warning' | 'info';

export interface SourceLocation {
	readonly file: string;
	// 1-based, as editors show them.
	readonly line: number;
	readonly column: number;
}

export interface Problem {
	readonly severity: Severity;
	readonly code: string;
	readonly message: string;
	readonly location?: SourceLocation;
}

export function formatProblem({ severity, code, message, location }: Problem): string {
	const text = `${severity} ${code}: ${message}`;
	if (!location) return text;
	return `${location.file}:${String(location.line)}:${String(location.column)} - ${text}`;
}
