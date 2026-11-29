import { defineConfig } from "@playwright/test";

// End-to-end tests load the built extension (dist/) into Chromium, so run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
});
