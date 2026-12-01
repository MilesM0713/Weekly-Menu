import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 90000,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:43179",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    channel: process.env.CI ? "chromium" : "chrome",
  },
  projects: [
    { name: "电脑", use: { viewport: { width: 1366, height: 900 } } },
    {
      name: "手机",
      use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command:
      "npm exec -- vite preview --host 127.0.0.1 --port 43179 --strictPort",
    url: "http://127.0.0.1:43179",
    reuseExistingServer: false,
  },
});
