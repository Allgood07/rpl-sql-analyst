import { defineConfig } from '@playwright/test';

const host = '127.0.0.1';
const port = 41783;
const baseURL = `http://${host}:${port}`;

export default defineConfig({
  testDir: './tests',
  use: { browserName: 'chromium', baseURL },
  webServer: {
    command: `npm run dev -- --host ${host} --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
