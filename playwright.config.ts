import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	snapshotPathTemplate: 'golden/{arg}{ext}',
	updateSnapshots: process.env['CI'] ? 'none' : 'missing',
	forbidOnly: Boolean(process.env['CI']),
	use: {
		// The full browser rather than the headless shell, which keeps every page focused.
		channel: 'chromium',
		// Shortcuts differ on macOS, so tests run as a browser on Linux unless they say otherwise.
		userAgent:
			'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
	}
});
