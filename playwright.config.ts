import "dotenv/config";
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 70000,
  expect: { timeout: 12000 },
  use: {
    baseURL: process.env.APP_URL,
    launchOptions: { executablePath: process.env.TEST_BROWSER },
    viewport: { width: 1440, height: 960 },
  },
});
