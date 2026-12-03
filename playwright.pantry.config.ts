import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/pantry-sync",
  workers: 1,
  timeout: 90000,
  use: { channel: process.env.CI ? "chromium" : "chrome", trace: "off" },
  webServer: {
    command: "npm exec -- vite --host 127.0.0.1 --port 43181 --strictPort",
    url: "http://127.0.0.1:43181",
    env: {
      VITE_SUPABASE_URL: "http://127.0.0.1:43182",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_fixture",
    },
    reuseExistingServer: false,
  },
});
