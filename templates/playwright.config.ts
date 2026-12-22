import { defineConfig } from "@playwright/test";

const json = process.env.VERIFY_PLAYWRIGHT_JSON;
const url = "http://localhost:3100";

// The tests run against the built app: run the build first.
export default defineConfig({
  testDir: "./e2e",
  reporter: json ? [["list"], ["json", { outputFile: json }]] : [["list"]],
  use: { baseURL: url },
  webServer: { command: "npx next start -p 3100", url, reuseExistingServer: false },
});
