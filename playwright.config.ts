import { defineConfig } from '@playwright/test';

// CI=false and CI=0 mean a local run.
const ci = !['', '0', 'false'].includes(process.env['CI']?.toLowerCase() ?? '');

export default defineConfig({
	testDir: 'e2e',
	updateSnapshots: ci ? 'none' : 'missing',
	forbidOnly: ci,
	use: {
		// The full browser rather than the headless shell, which keeps every page focused.
		channel: 'chromium',
		// Shortcuts differ on macOS, so tests run as a browser on Linux unless they say otherwise.
		userAgent:
			'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
	},
	// Only the golden cases record their results in golden/; other snapshots keep the default place.
	projects: [
		{ testIgnore: 'golden.spec.ts' },
		{ name: 'golden', testMatch: 'golden.spec.ts', snapshotPathTemplate: 'golden/{arg}{ext}' }
	]
});
