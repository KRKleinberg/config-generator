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

export default defineConfig([
	includeIgnoreFile(path.resolve(import.meta.dirname, '.gitignore')),
	{
		files: ['**/*.{js,mjs,cjs,ts,mts,cts,svelte}'],
		plugins: { js },
		extends: ['js/recommended'],
		languageOptions: { globals: globals.browser }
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
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: { parserOptions: { parser: tseslint.parser, svelteConfig } }
	},
	{
		rules: {
			'no-console': 'error',
			// Keeps event handlers like onclick={() => toggle(part)} on one line.
			'@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }]
		}
	},
	{
		files: ['src/core/log.ts'],
		rules: { 'no-console': 'off' }
	},
	{
		rules: {
			'no-eval': 'error',
			'no-restricted-globals': [
				'error',
				{ name: 'fetch', message: noNetwork },
				{ name: 'XMLHttpRequest', message: noNetwork },
				{ name: 'WebSocket', message: noNetwork },
				{ name: 'EventSource', message: noNetwork },
				{ name: 'localStorage', message: noStorage },
				{ name: 'sessionStorage', message: noStorage },
				{ name: 'indexedDB', message: noStorage },
				{ name: 'caches', message: noStorage }
			],
			'no-restricted-properties': [
				'error',
				{ object: 'navigator', property: 'sendBeacon', message: noNetwork },
				{ property: 'localStorage', message: noStorage },
				{ property: 'sessionStorage', message: noStorage },
				{ property: 'indexedDB', message: noStorage },
				{ property: 'caches', message: noStorage },
				{ object: 'document', property: 'cookie', message: noStorage },
				{ object: 'navigator', property: 'storage', message: noStorage },
				{ property: 'innerHTML', message: noHtml },
				{ property: 'outerHTML', message: noHtml },
				{ property: 'insertAdjacentHTML', message: noHtml },
				{ object: 'document', property: 'write', message: noHtml },
				{ object: 'document', property: 'writeln', message: noHtml }
			]
		}
	}
]);
