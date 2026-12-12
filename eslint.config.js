import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import svelteConfig from './svelte.config.js';

const noNetwork = 'Config Generator never uses the network.';
const noStorage = 'Nothing is written to disk without a user action.';
const noHtml = 'Build DOM nodes instead; Trusted Types blocks HTML strings.';
const noWorkers = 'Config Generator runs no code outside the page.';
const noOtherWindows = 'Config Generator never reaches other windows.';
const noWindowAlias =
	'Use members of the window where they are read; an alias hides them from these rules.';
const noComputedWindow = 'Name members of the window; a computed name hides them from these rules.';
const noDeclare =
	'Import what the code needs; a declared global hides the real one from these rules.';

// Banned both as globals and as properties of any object, which also catches window.fetch,
// globalThis.fetch, destructuring and aliases of the global object.
const bannedGlobals = {
	fetch: noNetwork,
	XMLHttpRequest: noNetwork,
	WebSocket: noNetwork,
	WebSocketStream: noNetwork,
	EventSource: noNetwork,
	WebTransport: noNetwork,
	RTCPeerConnection: noNetwork,
	fetchLater: noNetwork,
	Worker: noWorkers,
	SharedWorker: noWorkers,
	localStorage: noStorage,
	sessionStorage: noStorage,
	indexedDB: noStorage,
	caches: noStorage,
	cookieStore: noStorage
};

// Banned as properties of any object.
const bannedProperties = {
	sendBeacon: noNetwork,
	serviceWorker: noWorkers,
	cookie: noStorage,
	storage: noStorage,
	innerHTML: noHtml,
	outerHTML: noHtml,
	insertAdjacentHTML: noHtml,
	setHTMLUnsafe: noHtml,
	parseHTMLUnsafe: noHtml,
	createContextualFragment: noHtml,
	parseFromString: noHtml,
	srcdoc: noHtml
};

// Other objects have methods and properties of these names too, so they are banned as globals and
// on windows only.
const windowMembers = { open: noNetwork, location: noNetwork, navigation: noNetwork };
const otherWindows = {
	top: noOtherWindows,
	parent: noOtherWindows,
	frames: noOtherWindows,
	opener: noOtherWindows
};
const windowMember = `[property.name=/^(?:${Object.keys(windowMembers).join('|')})$/]`;
// A window anywhere but in front of one of its members.
const notReadFrom = ':not(MemberExpression > .object)';
// Properties that hold a window on any object.
const windowProperty = '/^(?:window|opener|defaultView|contentWindow)$/';
// The page's own window by its global names, and the properties that hold a window only on a
// window, since trees have parent and top and other objects have frames and self.
const ownWindowNames = new Set(['window', 'self', 'globalThis']);
const windowOnlyProperties = new Set(['self', 'frames', 'top', 'parent']);

/**
 * Bans uses of the page's own window that would hide its members from the other rules. Scope
 * analysis tells the global window from locals of the same names, which selectors can't.
 * @type {import('eslint').Rule.RuleModule}
 */
const ownWindowRule = {
	meta: {
		type: 'problem',
		schema: [],
		messages: { alias: noWindowAlias, computed: noComputedWindow, network: noNetwork }
	},
	create(context) {
		/**
		 * Reports a window anywhere but in front of one of its members, and members that leave the page.
		 * @param {import('eslint').Rule.Node} window
		 */
		function check(window) {
			const member = window.parent;
			if (member.type !== 'MemberExpression' || member.object !== window) {
				context.report({ node: window, messageId: 'alias' });
			} else if (member.computed) {
				context.report({ node: member, messageId: 'computed' });
			} else if (member.property.type !== 'Identifier') {
				return;
			} else if (Object.hasOwn(windowMembers, member.property.name)) {
				context.report({ node: member, messageId: 'network' });
			} else if (windowOnlyProperties.has(member.property.name)) {
				check(member);
			}
		}

		return {
			'Program:exit'(program) {
				const scope = context.sourceCode.getScope(program);
				const references = [
					...scope.through,
					...[...ownWindowNames].flatMap((name) => scope.set.get(name)?.references ?? [])
				];
				for (const { identifier } of references) {
					if (ownWindowNames.has(identifier.name)) check(identifier);
				}
			}
		};
	}
};

export default defineConfig([
	includeIgnoreFile(path.resolve(import.meta.dirname, '.gitignore')),
	{
		files: ['**/*.{js,mjs,cjs,ts,mts,cts,svelte}'],
		plugins: { js },
		extends: ['js/recommended']
	},
	{
		files: ['src/**'],
		languageOptions: { globals: globals.browser }
	},
	{
		files: ['*.{js,ts}', 'build/**', 'e2e/**'],
		languageOptions: { globals: globals.node }
	},
	tseslint.configs.strictTypeChecked,
	tseslint.configs.stylisticTypeChecked,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: {
				projectService: { allowDefaultProject: ['*.js'] },
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.svelte']
			}
		}
	},
	// The config's own rule reads ESLint's syntax trees, whose types aren't installed.
	{
		files: ['eslint.config.js'],
		extends: [tseslint.configs.disableTypeChecked]
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: { parserOptions: { parser: tseslint.parser, svelteConfig } }
	},
	{
		rules: { 'no-console': 'error' }
	},
	{
		files: ['**/*.svelte'],
		rules: {
			// Keeps event handlers like onclick={() => toggle(part)} on one line.
			'@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }]
		}
	},
	{
		files: ['src/core/log.ts'],
		rules: { 'no-console': 'off' }
	},
	// The app's own rules. Build scripts and tests run in Node and never ship.
	{
		files: ['src/**'],
		plugins: { app: { rules: { 'own-window': ownWindowRule } } },
		rules: {
			'app/own-window': 'error',
			'no-eval': 'error',
			'no-restricted-globals': [
				'error',
				...Object.entries({ ...bannedGlobals, ...windowMembers, ...otherWindows }).map(
					([name, message]) => ({
						name,
						message
					})
				)
			],
			'no-restricted-properties': [
				'error',
				...Object.entries({ ...bannedGlobals, ...bannedProperties }).map(([property, message]) => ({
					property,
					message
				})),
				{ object: 'document', property: 'location', message: noNetwork },
				{ object: 'document', property: 'open', message: noHtml },
				{ object: 'document', property: 'write', message: noHtml },
				{ object: 'document', property: 'writeln', message: noHtml }
			],
			'no-restricted-syntax': [
				'error',
				{
					selector: 'ObjectExpression > Property[key.name=/^(?:innerHTML|outerHTML|srcdoc)$/]',
					message: noHtml
				},
				{
					selector: 'ObjectExpression > Property[key.value=/^(?:innerHTML|outerHTML|srcdoc)$/]',
					message: noHtml
				},
				{
					selector:
						'MemberExpression[object.property.name=/^(?:document|ownerDocument)$/][property.name=/^(?:open|write|writeln)$/]',
					message: noHtml
				},
				{
					selector:
						"MemberExpression[object.property.name=/^(?:document|ownerDocument)$/][property.name='location']",
					message: noNetwork
				},
				// A window reached as a property.
				{
					selector: `MemberExpression[object.property.name=${windowProperty}]${windowMember}`,
					message: noNetwork
				},
				// Stored, passed, cast or destructured, a window would hide its members from these rules.
				{
					selector: `MemberExpression[property.name=${windowProperty}]${notReadFrom}`,
					message: noWindowAlias
				},
				{
					selector: `MemberExpression[computed=true][object.property.name=${windowProperty}]`,
					message: noComputedWindow
				},
				{
					selector:
						':matches(VariableDeclaration, TSDeclareFunction, ClassDeclaration, TSEnumDeclaration)[declare=true]',
					message: noDeclare
				},
				// Named modules and namespaces; `declare module 'x'` and `declare global` declare no name.
				{
					selector: "TSModuleDeclaration[declare=true][id.type='Identifier'][kind!='global']",
					message: noDeclare
				}
			]
		}
	}
]);
