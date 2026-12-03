import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/live",
  timeout: 180000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:43180",
    channel: process.env.CI ? "chromium" : "chrome",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: {
    command:
      "npm exec -- vite preview --host 127.0.0.1 --port 43180 --strictPort",
    url: "http://127.0.0.1:43180",
    reuseExistingServer: false,
  },
});
