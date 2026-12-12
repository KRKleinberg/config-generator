// Arrow functions use no `this`, so each can be passed on its own, as in promise.catch(log.error).
export const log = {
	debug: (message: string, ...data: unknown[]): void => {
		if (import.meta.env.DEV) console.debug(message, ...data);
	},
	info: (message: string, ...data: unknown[]): void => {
		console.info(message, ...data);
	},
	warn: (message: string, ...data: unknown[]): void => {
		console.warn(message, ...data);
	},
	error: (message: string, ...data: unknown[]): void => {
		console.error(message, ...data);
	}
};
