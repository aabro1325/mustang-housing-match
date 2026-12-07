import { defineConfig } from "@playwright/test";

/** Full QA pass against a built extension. Set QA_DIST to the unpacked directory. */
export default defineConfig({
  testDir: "e2e",
  testMatch: "qa-pass.spec.ts",
  timeout: 300_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    viewport: { width: 480, height: 1000 },
    actionTimeout: 12_000,
    trace: "retain-on-failure",
    video: { mode: "on", size: { width: 480, height: 1000 } },
  },
  webServer: {
    command: "npx vite preview --outDir e2e/fixtures --port 4173 --strictPort",
    port: 4173,
    reuseExistingServer: true,
  },
});
