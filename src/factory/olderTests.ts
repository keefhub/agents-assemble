// The older specs a finished slice can break, run once at completion, and what was failing before the slice began.
//
// `affected` (affected.ts) picks them from the slice's own changes. A test that fails is looked at once more on the commit
// before the slice, in a worktree of its own: one that fails there too is not the slice's doing, is reported and does not stop
// the run. When that second look cannot be had (the old commit does not build here), every failure counts as the slice's.

import fs from "node:fs";
import path from "node:path";
import { affectedBy } from "./affected";
import { escapeRegExp } from "./gates";
import { git, readJson, runDir, say, sh, walkPlaywright, type PwSuite } from "./lib";
import { isE2ePath } from "./oldTests";
import { sliceBase, slicePaths } from "./reviewInput";

const LIMIT_MS = 90 * 60_000;

export type Failing = { title: string; file: string };

/** The tests a Playwright JSON report says failed, their file as a path of the repository. */
export function failingTests(reportFile: string): Failing[] {
  const out: Failing[] = [];
  walkPlaywright(readJson<{ suites?: PwSuite[] }>(reportFile)?.suites, (spec, file) => {
    if (!(spec.tests ?? []).some((t) => t.status === "unexpected")) return;
    const f = fs.existsSync(file) ? file : path.posix.join("e2e", file);
    if (!out.some((x) => x.title === spec.title && x.file === f)) out.push({ title: spec.title, file: f });
  });
  return out;
}

export type OlderRun = { ok: boolean; specs: string[]; failing: Failing[]; before: Failing[]; lines: string[] };

/** Runs a Playwright command through `verify`, in `cwd`; its failing tests come from the run's own JSON report. */
function run(command: string, log: string, cwd?: string): { status: number; failing: Failing[]; lines: string[] } {
  const report = log.replace(/\.log$/, ".playwright.json");
  fs.rmSync(report, { force: true });
  const r = sh("npm", ["run", "-s", "verify", "--", "--log", log, command], { timeout: LIMIT_MS, ...(cwd === undefined ? {} : { cwd }) });
  return { status: r.status ?? 1, failing: failingTests(report), lines: ((r.stdout ?? "") + (r.stderr ?? "")).split("\n") };
}

/** node_modules for the worktree: hard links (a link to the folder itself is refused by some bundlers), else a link. */
function lendModules(tree: string): void {
  const to = path.join(tree, "node_modules");
  if (!fs.existsSync("node_modules") || fs.existsSync(to)) return;
  if (sh("cp", ["-al", "node_modules", to]).status === 0) return;
  fs.rmSync(to, { recursive: true, force: true });
  fs.symlinkSync(path.resolve("node_modules"), to);
}

/** Which of these tests already failed on the commit before the slice; null when that commit could not be built or run here. */
function failedBefore(slug: string, failing: Failing[]): Failing[] | null {
  const base = sliceBase(slug);
  const tree = path.resolve(runDir(slug), "before");
  const drop = (): void => {
    git(["worktree", "remove", "--force", tree]);
    fs.rmSync(tree, { recursive: true, force: true });
    git(["worktree", "prune"]);
  };
  drop();
  if (git(["worktree", "add", "--detach", tree, base]).status !== 0) return null;
  try {
    lendModules(tree);
    const files = [...new Set(failing.map((f) => f.file))].filter((f) => fs.existsSync(path.join(tree, f)));
    if (files.length === 0) return [];
    const titles = failing.map((f) => escapeRegExp(f.title)).join("|").replace(/'/g, "'\\''");
    const log = path.resolve(runDir(slug), "completion-before-raw.log");
    const r = run(`npm run build && npx playwright test ${files.join(" ")} --workers=1 --grep '(${titles})$'`, log, tree);
    if (!fs.existsSync(log.replace(/\.log$/, ".playwright.json"))) return null; // it never got as far as the tests
    if (r.status !== 0 && r.failing.length === 0) return null; // it stopped for another reason than a failing test
    return r.failing.map((f) => ({ ...f, file: files.find((x) => x === f.file || x.endsWith(`/${f.file}`) || f.file.endsWith(x)) ?? f.file }));
  } finally {
    drop();
  }
}

/** The affected older specs, run after the slice's own spec passed (the build is current). */
export function runOlderTests(slug: string): OlderRun {
  const { affected } = affectedBy(slicePaths(slug, sliceBase(slug)));
  const specs = affected.map((a) => a.spec).filter((s) => s !== `e2e/${slug}.spec.ts` && isE2ePath(s));
  if (specs.length === 0) return { ok: true, specs, failing: [], before: [], lines: ["Older specs this slice can break: none"] };
  say(`older specs this slice can break: ${specs.join(", ")}`);
  const r = run(`npx playwright test ${specs.join(" ")} --workers=1`, path.join(runDir(slug), "completion-older-raw.log"));
  const head = [`Older specs this slice can break (${specs.length}): ${specs.join(", ")}`, ...r.lines];
  if (r.status === 0) return { ok: true, specs, failing: [], before: [], lines: head };
  if (r.failing.length === 0) return { ok: false, specs, failing: [], before: [], lines: head };
  const before = failedBefore(slug, r.failing);
  if (before === null) say("the commit before the slice could not be run here: every failure counts as this slice's");
  const old = r.failing.filter((f) => (before ?? []).some((b) => b.title === f.title && b.file === f.file));
  const failing = r.failing.filter((f) => !old.includes(f));
  const lines = [...head, ...old.map((f) => `FAILED BEFORE THIS SLICE TOO (not its doing): ${f.file} "${f.title}"`), ...(before === null ? ["The commit before the slice could not be run here, so nothing says whether these failed before."] : [])];
  return { ok: failing.length === 0, specs, failing, before: old, lines };
}
