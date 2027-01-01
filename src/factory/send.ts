// `factory send <station> <slug> <N> --brief <file>`: one worker, sent by the factory-orchestrator after a failure, with the
// orchestrator's own instructions. Whom it sends, in what order and how often is its decision; nothing here chooses. The checks are
// not: after the workers, `step` (or `complete --verify`) runs again and the same red check, gate and review judge the result.
//
// What a Step's tests check is locked once red has held. Only the test author may change it, and only this way:
//   - its changes are compared with the locked tests, recorded (oldTests.ts) and always sent to the risk review;
//   - a test may not be skipped or left without an assertion;
//   - a test an earlier Step or feature wrote changes what it checks, or goes, only with `--decision`: a Decision of the spec;
//   - anything else is put back, and that is a failure like any other.

import fs from "node:fs";
import path from "node:path";
import { nameOf, requireDecision, type Where } from "./ledger";
import { blocked, bookkeeping, checkSlug, checkStep, committedSteps, git, isNoise, parseArgs, refuse, requireWorkBranch, say, takeLock } from "./lib";
import { lockDir, relock } from "./locks";
import { citesDecision, readOldTests, writeOldTests, type OldTestChange } from "./oldTests";
import { createRunner, findingLines, nextAttempt, reportFileOf, type Report } from "./runner";
import { readStep, specPath } from "./spec";
import { failWithStop, recordFailure, type StopOptions } from "./stop";
import { testBlocks } from "./testChecks";
import { dirtySnapshot, strayChanges } from "./tree";

/** The stations the orchestrator may send. The reviews are run by `step` and `complete`, the spec writer by `revise`. */
const SENT = ["implement", "fix", "tests", "test-update", "diagnose"];

export function cmdSend(args: string[]): string {
  const p = parseArgs(args, ["brief", "decision", "timeout-min"], ["pr", "no-push"]);
  const station = p.positional[0] ?? "";
  if (!SENT.includes(station)) return refuse(`not-a-worker-to-send ${station || "none"} (${SENT.join(", ")})`);
  const slug = checkSlug(p.positional[1]);
  const step = checkStep(p.positional[2]);
  if (p.positional.length > 3) refuse("too-many-arguments");
  const brief = p.flags.brief;
  if (brief === undefined) return refuse("missing-brief");
  if (readStep(slug, step) === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  const decision = p.flags.decision ?? "";
  if (decision !== "" && !citesDecision(fs.readFileSync(specPath(slug), "utf8"), decision)) return refuse("decision-not-in-the-spec");
  const branch = requireWorkBranch();
  takeLock();
  const committed = committedSteps(slug).has(step);
  const where: Where = committed ? "completion" : step;
  requireDecision(slug, where);

  const o: StopOptions = { detailName: `stop-detail-${step}`, branch: p.bools.has("pr") && !p.bools.has("no-push") ? branch : null, step, where };
  const attempt = nextAttempt(slug, station, step);
  const locked = fs.existsSync(lockDir(slug, step));
  const guarded = (station === "tests" || station === "test-update") && (committed || locked);
  const was = guarded ? snapshotE2e() : new Map<string, string>();
  const dirty = guarded ? dirtySnapshot() : new Map<string, string>();
  const touched = (): string[] => {
    const now = snapshotE2e();
    return [...new Set([...was.keys(), ...now.keys()])].filter((f) => was.get(f) !== now.get(f));
  };
  const putBack = (): string[] => {
    const files = touched();
    for (const f of files) restore(f, was.get(f));
    return files.length === 0 ? [] : [`Its changes to the tests were put back: ${files.join(", ")}`];
  };
  // A worker that gave no usable answer leaves its code for the orchestrator to judge; half a change to a locked test is put back.
  const stop = (reason: string, lines: string[]): never => failWithStop(slug, reason, [`The ${station} worker sent for ${nameOf(where)} failed.`, ...lines, ...(guarded ? putBack() : [])], o);
  const file = reportFileOf(slug, station, step, attempt);
  const timeout = p.flags["timeout-min"];
  const report: Report = createRunner(stop, { once: true }).worker([station, slug, String(step), "--attempt", String(attempt), "--brief", brief, ...(timeout === undefined ? [] : ["--timeout-min", timeout])], file);
  if (report.status === "BLOCKED") {
    recordFailure(slug, "worker-blocked", [`The ${station} worker sent for ${nameOf(where)} says it cannot do it.`, ...findingLines(report), ...(guarded ? putBack() : []), `Its report: ${file}`], o);
    return blocked(`${station}-blocked`);
  }
  if (guarded) {
    const files = touched();
    const outside = strayChanges(dirty, [...files, ...bookkeeping(slug)]).filter((f) => !isNoise(slug, f));
    const wrong = [...outside.map((f) => `${f} was changed, and the test author changes tests only`), ...judge(slug, step, files, committed, decision, report.summary ?? "")];
    if (wrong.length > 0) return failWithStop(slug, "test-update-failed", ["The test author's change to the locked tests was not accepted:", ...wrong, ...putBack(), `Its report: ${file}`], o);
    if (!committed) relock(slug, step, files);
  }
  say(`Run it again to have the result checked: npm run factory -- ${committed ? `complete ${slug} --verify` : `step ${slug} ${step}`}`);
  return `${station} ${slug} ${step} a${attempt} done; nothing is checked yet`;
}

const SKIPPED = /\b(?:test|it|describe)(?:\.describe)?\.(?:skip|fixme|only)\b/g;
const headText = (ref: string, f: string): string | null => ((r) => (r.status === 0 ? r.out : null))(git(["show", `${ref}:${f}`]));

/** What is wrong with the test author's changes (empty: nothing, and they are recorded for the gate and the review). */
function judge(slug: string, step: number, files: string[], committed: boolean, decision: string, why: string): string[] {
  const record = readOldTests(slug, step);
  const wrong: string[] = [];
  for (const f of files) {
    const copy = path.join(lockDir(slug, step), f);
    const head = headText("HEAD", f);
    const origin = f in record.before ? record.before[f] : !committed && fs.existsSync(copy) ? fs.readFileSync(copy, "utf8") : head;
    const text = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
    const earlier = record.changes.filter((c) => c.file === f);
    record.changes = record.changes.filter((c) => c.file !== f);
    if (text === (origin ?? "")) {
      delete record.before[f]; // back to what it was: nothing was changed
      continue;
    }
    const older = new Set(testBlocks(head ?? "").tests.map((t) => t.title));
    const was = testBlocks(origin ?? "");
    const now = testBlocks(text);
    const add = (title: string, action: OldTestChange["action"]): void => {
      const cited = earlier.find((c) => c.title === title)?.decision || decision;
      const moved = action === "replace-test" || action === "remove-test";
      if (moved && older.has(title) && cited === "") wrong.push(`${f}: "${title}" was there before this work, and what it checks changes only with a Decision of the spec (--decision)`);
      record.changes.push({ title, action, file: f, decision: moved ? cited : "", why });
    };
    const fresh = now.tests.filter((t) => !was.tests.some((x) => x.title === t.title));
    for (const t of was.tests) {
      const still = now.tests.find((x) => x.title === t.title);
      if (still === undefined) add(t.title, fresh.length > 0 ? "replace-test" : "remove-test");
      else if (still.checks.join("\n") !== t.checks.join("\n")) add(t.title, "replace-test");
      else if (still.text !== t.text) add(t.title, "repair-test");
      if (still !== undefined && still.checks.length === 0 && t.checks.length > 0) wrong.push(`${f}: "${t.title}" asserts nothing any more`);
    }
    for (const t of fresh) {
      add(t.title, "add-test");
      if (t.checks.length === 0) wrong.push(`${f}: "${t.title}" asserts nothing`);
    }
    if (was.outside.join("\n") !== now.outside.join("\n")) add("(the assertions in its helpers and hooks)", "replace-test");
    if (!record.changes.some((c) => c.file === f)) add("(only its helpers or set-up)", "repair-test");
    if ((text.match(SKIPPED) ?? []).length > ((origin ?? "").match(SKIPPED) ?? []).length) wrong.push(`${f}: a test is skipped or run alone now`);
    record.before[f] = origin;
  }
  if (wrong.length > 0) return wrong;
  writeOldTests(slug, step, record);
  // The test author cannot delete a file: one whose last test was removed goes here.
  for (const f of files) if (/\.spec\.ts$/.test(f) && fs.existsSync(f) && testBlocks(fs.readFileSync(f, "utf8")).tests.length === 0) fs.rmSync(f);
  return [];
}

/** Every source file under e2e/ with its text. */
function snapshotE2e(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const p = path.posix.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.[cm]?[jt]sx?$/.test(e.name)) out.set(p, fs.readFileSync(p, "utf8"));
    }
  };
  walk("e2e");
  return out;
}

function restore(file: string, text: string | undefined): void {
  if (text === undefined) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, text);
}
