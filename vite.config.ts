import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { configDefaults } from 'vitest/config';
import { csp } from './build/csp.ts';

export default defineConfig({
	plugins: [svelte(), viteSingleFile(), csp()],
	// The polyfill calls fetch, and every current browser supports modulepreload.
	build: { modulePreload: { polyfill: false } },
	test: { include: ['**/*.{test,spec}.ts'], exclude: [...configDefaults.exclude, 'e2e/**'] }
});
