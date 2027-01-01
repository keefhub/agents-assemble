// `factory check-tree` and `factory discard`: what is dirty in the work tree, and the one way a run may throw work away.
//
// A dirty path is one of three things: the factory's own bookkeeping (`events.jsonl` and `log.md` of the slug,
// AGENTS.md, next-env.d.ts, the run logs), the unfinished step's own work (a path its manifest declares: the Step's
// Files, the e2e files of its Tests and Verify lines, `package-lock.json` when it lists `package.json`), or anything else, which is the owner's
// and is never touched. `discard` removes only the second kind and refuses, before changing anything, when there is a third.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { checkSlug, checkStep, committedSteps, gitLiteral, isNoise, parseArgs, refuse, fail, requireWorkBranch, runDir, say, statusEntries, takeLock, warn, writeBrief, type StatusEntry } from "./lib";
import { failed } from "./ledger";
import { lockDir } from "./locks";
import { oldTestFiles } from "./oldTests";
import { inManifest, listSteps, readStep, specPath } from "./spec";

/** The paths Step N may leave in the tree. */
export function stepManifest(slug: string, step: number): string[] | null {
  const info = readStep(slug, step);
  if (info === null) return null;
  const files = info.files.map((f) => f.path);
  return [...files, ...info.tests, ...oldTestFiles(slug, step), ...(files.includes("package.json") ? ["package-lock.json"] : [])];
}

/** The paths a fix after the last Step may leave in the tree: the files of any Step of the slice. */
export const sliceManifest = (slug: string): string[] => [...new Set((listSteps(slug) ?? []).flatMap((s) => stepManifest(slug, s) ?? []))];

/** The first Step of the spec that has no commit (null when every one has, or the spec has no Section 8). */
export function currentStep(slug: string): number | null {
  const steps = listSteps(slug);
  if (steps === null) return null;
  const done = committedSteps(slug);
  return steps.find((s) => !done.has(s)) ?? null;
}

/** The dirty paths of the work tree with a hash of each one's content (`absent` for a deleted file), run-log scratch left out. */
export function dirtySnapshot(): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of statusEntries()) {
    for (const p of e.orig === undefined ? [e.path] : [e.orig, e.path]) {
      let h = "absent";
      try {
        h = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
      } catch {
        /* deleted, or a directory */
      }
      out.set(p, h);
    }
  }
  return out;
}

/** The paths that changed since `before` (a snapshot) and are not in `allowed`: what a worker touched outside its files. */
export function strayChanges(before: Map<string, string>, allowed: string[]): string[] {
  const now = dirtySnapshot();
  const stray: string[] = [];
  for (const [p, h] of now) if (before.get(p) !== h && !allowed.includes(p)) stray.push(p);
  for (const p of before.keys()) if (!now.has(p) && !allowed.includes(p)) stray.push(p); // a dirty path that was put back is still a touch
  return stray.sort();
}

type Dirt = { step: StatusEntry[]; outside: StatusEntry[] };

/** Splits the dirty paths: the step's own work, and everything that is neither that nor bookkeeping. `tolerate` are
 *  further paths that are not a problem for the caller (the spec files, which `check-tree` lets a spec stage leave). */
function classify(slug: string, manifest: string[], tolerate: string[] = []): Dirt {
  const dirt: Dirt = { step: [], outside: [] };
  for (const e of statusEntries()) {
    const paths = e.orig === undefined ? [e.path] : [e.orig, e.path];
    if (paths.every((p) => isNoise(slug, p))) continue;
    if (paths.every((p) => isNoise(slug, p) || inManifest(p, manifest))) dirt.step.push(e);
    else if (paths.every((p) => isNoise(slug, p) || inManifest(p, manifest) || tolerate.includes(p))) continue;
    else dirt.outside.push(e);
  }
  return dirt;
}

const show = (e: StatusEntry): string => `${e.xy === "??" ? "untracked" : e.xy.trim()} ${e.orig === undefined ? "" : `${e.orig} -> `}${e.path}`;

/** `factory check-tree <slug>`: OK when the tree holds nothing but bookkeeping and the unfinished step's own work (a stopped
 *  or dead run that `step` resumes). Otherwise REFUSED `dirty-tree`, the paths printed and kept in
 *  `.run-logs/<slug>/briefs/dirty-tree.md`, which is the detail of the stop the caller writes. */
export function cmdCheckTree(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  const current = currentStep(slug);
  // Every Step committed: only a completion that failed has work of its own in the tree (what the workers sent since left there).
  const manifest = current !== null ? (stepManifest(slug, current) ?? []) : failed(slug)?.where === "completion" ? sliceManifest(slug) : [];
  const dirt = classify(slug, manifest, [specPath(slug), `docs/features/${slug}/impact.md`]);
  if (dirt.outside.length > 0) {
    const lines = dirt.outside.map(show);
    for (const l of lines) say(`dirty: ${l}`);
    const file = writeBrief(slug, "dirty-tree", "The tree has changes that no step owns", lines);
    say(`detail: ${file}`);
    return refuse("dirty-tree");
  }
  if (dirt.step.length > 0) {
    if (current === null) return "clean apart from the work of a fix after the last step";
    say(`step ${current} has uncommitted work of its own (${dirt.step.length} path(s)); \`step\` resumes it`);
    return `clean apart from the work of step ${current}`;
  }
  return "clean";
}

/** `factory discard <slug> <N|current|completion>`: throws away Step N's uncommitted work, by path, and its run-log files
 *  (`completion`: the uncommitted work of a fix after the last Step; its reports stay).
 *  Refuses (`dirty-outside-the-step`, nothing changed) when any other path is dirty, and (`step-already-committed`) a
 *  Step that has a commit. Never `git clean`, never a glob. */
export function cmdDiscard(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 2) refuse("too-many-arguments");
  if (p.positional[1] === "completion") {
    const last = listSteps(slug)?.at(-1);
    if (last === undefined) return refuse(`no-section-8-in-${specPath(slug)}`);
    if (currentStep(slug) !== null) return refuse("steps-not-committed");
    requireWorkBranch();
    takeLock();
    return discardStep(slug, last, sliceManifest(slug), false);
  }
  let step: number;
  if (p.positional[1] === "current") {
    if (listSteps(slug) === null) return refuse(`no-section-8-in-${specPath(slug)}`);
    const cur = currentStep(slug);
    if (cur === null) return refuse("no-current-step");
    step = cur;
  } else step = checkStep(p.positional[1]);
  const manifest = stepManifest(slug, step);
  if (manifest === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  requireWorkBranch();
  takeLock();
  if (committedSteps(slug).has(step)) return refuse("step-already-committed");
  return discardStep(slug, step, manifest, true);
}

/** The discard itself, with the manifest the caller worked out (`revise` computes it before the spec changes). With
 *  `logs` false only the work tree is touched. */
export function discardStep(slug: string, step: number, manifest: string[], logs: boolean): string {
  const dirt = classify(slug, manifest);
  if (dirt.outside.length > 0) {
    for (const e of dirt.outside) say(`kept (not step ${step}'s): ${show(e)}`);
    return refuse("dirty-outside-the-step");
  }
  for (const e of dirt.step) {
    for (const q of [e.path, e.orig]) if (q !== undefined && (path.isAbsolute(q) || q.split("/").includes(".."))) return refuse("path-not-in-the-repo");
  }
  let restored = 0;
  let removed = 0;
  for (const e of dirt.step) {
    const lit = (args: string[]): void => {
      const r = gitLiteral(args);
      if (r.status !== 0) fail(`git-failed ${args.slice(0, 2).join(" ")} ${e.path}: ${r.err.split("\n")[0]}`);
    };
    if (e.xy === "??") {
      fs.rmSync(e.path, { force: true });
      say(`removed ${e.path}`);
      removed++;
      continue;
    }
    // A rename's old path is put back, unless it is the factory's own bookkeeping or scratch: that is never restored.
    if (e.orig !== undefined && !isNoise(slug, e.orig)) {
      lit(["restore", "--source=HEAD", "--staged", "--worktree", "--", e.orig]);
      say(`restored ${e.orig}`);
      restored++;
    }
    if (e.xy[0] === "A" || e.xy[1] === "A" || e.orig !== undefined) {
      lit(["rm", "-f", "-q", "--", e.path]); // new in the index (or marked intent-to-add): gone from the index and the work tree
      say(`removed ${e.path}`);
      removed++;
    } else {
      lit(["restore", "--source=HEAD", "--staged", "--worktree", "--", e.path]);
      say(`restored ${e.path}`);
      restored++;
    }
  }
  const left = classify(slug, manifest).step;
  if (left.length > 0) warn(`still dirty after the discard: ${left.map(show).join("; ")}`);
  if (!logs) return `step ${step}: ${restored} restored, ${removed} removed`;

  // Step N's own run-log files: its reports, gate verdict, packet and briefs. Other steps' files and the lock stay.
  const dir = runDir(slug);
  let deleted = 0;
  const drop = (sub: string, re: RegExp): void => {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d)) {
      if (!re.test(f)) continue;
      fs.rmSync(path.join(d, f), { force: true });
      deleted++;
    }
  };
  drop("reports", new RegExp(`^[a-z]+(?:-[a-z]+)*-${step}-a\\d+\\.json$`));
  drop("briefs", new RegExp(`^(?:red|fix|stop-detail|guards|diagnose|test-update)-${step}(?:-a\\d+)?\\.md$`));
  drop(".", new RegExp(`^(?:gate-${step}\\.json|red-${step}\\.json|old-tests-${step}\\.json|step-${step}\\.md)$`));
  fs.rmSync(lockDir(slug, step), { recursive: true, force: true });
  say(`deleted ${deleted} run-log file(s) of step ${step}`);
  return `step ${step}: ${restored} restored, ${removed} removed, ${deleted} run-log file(s) deleted`;
}
