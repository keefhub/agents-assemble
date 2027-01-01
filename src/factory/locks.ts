// The lock on a Step's tests. `red` copies every test file the Step has changed to `.run-logs/<slug>/locked-<N>/` once the
// red check holds; from then on the gate compares each test file with that copy (one the Step had not changed, with HEAD) and fails
// a title or an assertion that moved (`LOCKED`, src/sh/check-task.sh). Only the conveyor renews the copy, after a change
// by a test author the factory-orchestrator sent (send.ts). A completion fix has no lock: its Step is committed already.

import fs from "node:fs";
import path from "node:path";
import { changedPaths, runDir, writeFileDeep } from "./lib";

export const isTestFile = (p: string): boolean => /(^|\/)tests\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);

export const lockDir = (slug: string, step: number): string => path.join(runDir(slug), `locked-${step}`);

/** Renews the copy of these files only: what a worker did to any other test file is never locked in by this. */
export function relock(slug: string, step: number, files: string[]): void {
  for (const f of files.filter(isTestFile)) {
    const copy = path.join(lockDir(slug, step), f);
    if (fs.existsSync(f)) writeFileDeep(copy, fs.readFileSync(f, "utf8"));
    else fs.rmSync(copy, { force: true });
  }
}

/** Copies the Step's changed test files as they are now, in place of an earlier copy. A test file that is gone has none. */
export function lockTests(slug: string, step: number): string[] {
  const dir = lockDir(slug, step);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const files = [...new Set(changedPaths())].filter((p) => isTestFile(p) && fs.existsSync(p));
  for (const f of files) writeFileDeep(path.join(dir, f), fs.readFileSync(f, "utf8"));
  return files;
}
