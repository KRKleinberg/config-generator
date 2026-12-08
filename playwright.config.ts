import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: Boolean(process.env['CI']),
	use: process.env['CI'] ? {} : { channel: 'msedge' }
});
