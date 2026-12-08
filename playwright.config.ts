import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	snapshotPathTemplate: 'golden/{arg}{ext}',
	updateSnapshots: process.env['CI'] ? 'none' : 'missing',
	forbidOnly: Boolean(process.env['CI']),
	use: process.env['CI'] ? {} : { channel: 'msedge' }
});
