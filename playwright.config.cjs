const path = require("node:path");
const os = require("node:os");
const { defineConfig } = require("playwright/test");

const runId = process.env.BEATMARKS_TEST_RUN || `${new Date().toISOString().replaceAll(":", "-")}-${process.pid}`;
process.env.BEATMARKS_TEST_RUN = runId;
const baseURL = "http://127.0.0.1:4173";

module.exports = defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.cjs",
  workers: 1,
  timeout: 30000,
  expect: { timeout: 6000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  outputDir: path.join(os.tmpdir(), "beatmarks-tests", runId),
  reporter: "list",
  use: {
    baseURL,
    channel: "chrome",
    headless: true,
    launchOptions: { args: ["--mute-audio"] },
    trace: "off",
    screenshot: "off",
    video: "off"
  },
  projects: [
    { name: "desktop-chrome", use: { viewport: { width: 1280, height: 900 } } },
    {
      name: "touch-chrome",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1
      }
    }
  ],
  webServer: {
    command: "node tests/server.cjs",
    url: baseURL,
    env: { PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter) },
    reuseExistingServer: false,
    timeout: 10000
  }
});
