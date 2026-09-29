import { defineConfig } from "@playwright/test";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const vite = join(dirname(createRequire(join(__dirname, "apps/web/package.json")).resolve("vite/package.json")), "bin/vite.js");
const testDatabase = new URL(process.env.DATABASE_URL ?? 'http://invalid');
if (process.env.WORKFORCE_TEST_DATABASE !== 'owned-temporary-cluster' || testDatabase.hostname !== '127.0.0.1' || testDatabase.pathname !== '/astra_workforce_test') {
  throw new Error('Browser tests require the helper-owned database. Use npm run test:e2e -- verify.');
}
const api = process.env.WORKFORCE_API_PORT ?? "25440";
const web = process.env.WORKFORCE_WEB_PORT ?? "25441";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: 0,
  timeout: 45000,
  use: {
    baseURL: `http://127.0.0.1:${web}`,
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node apps/api/dist/main.js",
      url: `http://127.0.0.1:${api}/api/me`,
      reuseExistingServer: false,
      timeout: 30000,
      env: { PORT: api, WEB_ORIGIN: `http://127.0.0.1:${web}` },
    },
    {
      command: `node "${vite}" apps/web --host 127.0.0.1 --port ${web} --strictPort`,
      url: `http://127.0.0.1:${web}`,
      reuseExistingServer: false,
      timeout: 30000,
      env: { API_TARGET: `http://127.0.0.1:${api}` },
    },
  ],
});
