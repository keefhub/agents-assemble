// agents-assemble's own tests: the conveyor CLI, run against throwaway git repositories with stub workers. Node only:
// no browser and no server.
import { defineConfig, type ReporterDescription } from "@playwright/test";

const jsonReport = process.env.VERIFY_PLAYWRIGHT_JSON;
const reporter: ReporterDescription[] = jsonReport ? [["list"], ["json", { outputFile: jsonReport }]] : [["list"]];

export default defineConfig({
  testDir: "./test",
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  reporter,
  timeout: 120_000,
  use: { trace: "off" },
});
