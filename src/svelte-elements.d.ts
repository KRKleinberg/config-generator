// Svelte's element types don't list interest invokers yet.
declare module 'svelte/elements' {
	export interface HTMLButtonAttributes {
		interestfor?: string | undefined | null;
	}
	export interface DOMAttributes<T extends EventTarget> {
		oninterest?: EventHandler<Event, T> | undefined | null;
	}
}

export {};
