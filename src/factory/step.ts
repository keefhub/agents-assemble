// `factory step <slug> <N>`: one task end to end, so the rules (attempt limits, what triggers a risk review, when a
// stop is written) live in code and not in a skill's prose. The skills call this one command per task.
//
//   [build when .next is stale] -> tests (test author) -> red -> implement -> gate -> [answer -> gate] -> [risk-review -> [fix -> gate -> risk-review]] -> commit
//
// A gate whose tests fail is not retried blindly: `diagnose` says why each one fails and what to do next (diagnose.ts), and
// that is run: a fix of the code, a change to an old test a Decision made obsolete, a second run, or BLOCKED for the
// spec writer. Any other gate failure names its own cause and goes straight to the fix.
//
// A Step whose Files add or change no e2e/ file (a docs Step) skips the build check, tests and red: implement -> gate -> ...
//
// One fix per step: the Step gets at most two attempts in all (implement, then one fix), whichever check failed first. One
// change to old tests and one second run are allowed beside it.
//
// `--fix <brief>` is the completion fix: the Step is already committed, one `fix` worker is briefed with the failure
// (the feature's e2e run or the feature review), then gate, risk review when the gate asks for it, and a commit
// `fix(<slug>): step <N> completion fix`. There is no second attempt: a failure stops the run.
//
// A step that fails ends in a stop with its real token (`stop.md`, a `stop` event) and, with `--pr`, a draft pull
// request into develop (`--no-push` turns that off; `--pr` and `--no-push` together push nothing). Any REFUSED of a
// chained command after a worker has run is a stop too (`refused-<token>`), since the work exists and the run ended.
// BLOCKED (a worker says the spec needs a decision) is neither: exit 3, no stop. A previous stop.md is removed when
// the step starts: a resumed run is no longer stopped (the stop events stay in events.jsonl).
//
// Resuming (run the same command again; nothing is repeated that already holds):
//   - the Step has a `Factory-Step: <slug>/<N>` trailer in the branch history: OK `already-done`, nothing is run;
//   - a `red` event with outcome `pass` for this Step, recorded under the spec.md that is on disk now, and a DONE tests
//     report: the tests and the red check are skipped (the tests stay exactly as they are). A spec that changed since
//     (a revision after BLOCKED) runs the test author again;
//   - then, an implement report that is DONE (attempt 1) means the first implementation is not run again, and a fix
//     report of attempt 2 means the second attempt was already made. The gate and the reviews are always run again,
//     since a verdict is only worth something for the tree it ran on.

import fs from "node:fs";
import path from "node:path";
import { lineOf, readDecisions, verdictOf } from "./decisions";
import { cmdDispatch } from "./dispatch";
import { codeBrief, diagnose, failingInGate, restoreOldTests, updateOldTests, type Diagnosis, type Finding } from "./diagnose";
import { readOldTests } from "./oldTests";
import { createRunner, findingLines, reportFileOf, type Report } from "./runner";
import { writeRiskReviewInput } from "./reviewInput";
import { buildIfStale, cmdCommit, cmdGate, cmdRed, gatePath, redPath, type GateFile } from "./gates";
import { blocked, checkSlug, checkStep, committedSteps, lastAttempt, parseArgs, readEvents, readJson, refuse, requireWorkBranch, runDir, say, takeLock, writeBrief } from "./lib";
import { readStep, specHash, specPath } from "./spec";
import { failWithStop } from "./stop";

/** The red failures the test author may retry, with the red output as the brief; any other is a stop. */
const RED_RETRY = new Set(["tests-pass-before-code", "red-not-proven", "tests-do-not-typecheck", "regression-tag-misused", "retired-test-unchanged"]);

type Conflict = { file: string; test: string; why: string };
/** The tests an implementer says its finished code contradicts (`testConflicts`). */
const conflictsOf = (r: (Report & { testConflicts?: Conflict[] }) | null): Conflict[] => r?.testConflicts ?? [];

const reportPath = (slug: string, station: string, step: number, attempt: number): string => reportFileOf(slug, station, step, attempt);

/** True when the Step's latest red check passed under the spec.md that is on disk now. */
function redHolds(slug: string, step: number): boolean {
  const reds = readEvents(slug).filter((e) => e.type === "red" && e.step === step);
  const last = reds[reds.length - 1];
  if (last === undefined || last.outcome !== "pass") return false;
  const now = specHash(slug);
  return now !== null && typeof last.detail === "string" && last.detail.includes(`spec=${now}`);
}

/** The highest attempt number of a test author's report for this Step (0 when none). */
function lastTestsAttempt(slug: string, step: number): number {
  const dir = path.join(runDir(slug), "reports");
  let max = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = new RegExp(`^tests-${step}-a(\\d+)\\.json$`).exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function cmdStep(args: string[]): string {
  const p = parseArgs(args, ["fix", "old-tests"], ["no-push", "pr", "no-code"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  if (p.positional.length > 2) refuse("too-many-arguments");
  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  // A Step whose Files add or change no test file (a docs Step, a compiler-only Step) has no tests to write and nothing
  // a red check could prove: it goes straight to implement and the gate, which still runs its Verify commands.
  const writesTests = info.files.some((f) => /^e2e\//.test(f.path) && (f.verb === "add" || f.verb === "change"));
  const completionFix = p.flags.fix;
  const noPush = p.bools.has("no-push");

  // Refused up front: the whole run would end in a refused commit otherwise.
  const branch = requireWorkBranch();
  takeLock();
  fs.mkdirSync(path.join(runDir(slug), "briefs"), { recursive: true });

  // Decisions keep what was asked (docs/factory/decisions.md): before already-done and before any worker.
  const decisions = readDecisions([slug]);
  const narrows = verdictOf(decisions);
  if (narrows !== null) {
    const lines = decisions.items.filter((n) => n.malformed || n.forbidden).map(lineOf);
    if (narrows === "narrows-done") lines.push(`Only the owner can drop part of the definition of done. Answer with a ruling (/spec-this ${slug} revise) or amend the intent's §6.`);
    return failWithStop(slug, narrows, lines, { detailName: `stop-detail-${step}`, branch: p.bools.has("pr") && !noPush ? branch : null, step: null, attempt: null });
  }

  if (completionFix === undefined && committedSteps(slug).has(step)) return "already-done";
  fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true });

  // Once a worker has run (or, on a resume, once earlier workers' files are in the tree) any REFUSED of a chained command
  // is a stop and not a plain refusal, since the work would otherwise be left behind with no word of it.
  const stopAndFail = (reason: string, lines: string[]): never =>
    failWithStop(slug, reason, lines, { detailName: `stop-detail-${step}`, branch: p.bools.has("pr") && !noPush ? branch : null, step, attempt });
  const runner = createRunner(stopAndFail);
  const run = runner.run;

  /** One worker, with an optional brief. A station fault stops the run; BLOCKED ends it with exit 3 and no stop. */
  const worker = (station: string, attempt: number, brief?: string): Report => {
    const file = reportPath(slug, station, step, attempt);
    const report = runner.worker([station, slug, String(step), "--attempt", String(attempt), ...(brief === undefined ? [] : ["--brief", brief])], file);
    // An implementer blocked only by tests it may not change has written its code: the gate runs those tests and the diagnosis decides.
    if (report.status === "BLOCKED" && conflictsOf(report).length === 0) {
      say(`REPORT: ${file}`);
      return blocked(`${station}-blocked`);
    }
    return report;
  };

  let attempt = 1;
  let gateFailToken = "task-failed-twice";
  let resumed = false;

  if (completionFix !== undefined) {
    // ---- completion fix: one fix worker, then the same gate and review as any step, no second attempt ----
    attempt = Math.max(2, lastAttempt(slug, step) + 1);
    gateFailToken = "completion-fix-failed";
    // `complete` has asked why already: `--old-tests` names the file with the old tests to change, and `--no-code` says that is all.
    const oldTests = p.flags["old-tests"] === undefined ? null : readJson<Finding[]>(p.flags["old-tests"]);
    if (oldTests !== null) {
      const update = updateOldTests(slug, step, runner, oldTests, false);
      if (!update.ok) return stopAndFail("test-update-failed", update.why);
    }
    if (!p.bools.has("no-code")) worker("fix", attempt, completionFix);
  } else {
    // ---- tests and red ----
    resumed = !writesTests || (readJson<Report>(reportPath(slug, "tests", step, 1))?.status === "DONE" && redHolds(slug, step));
    if (!writesTests) {
      runner.markRan();
      say(`step ${step} names no test file: no test author and no red check`);
    } else if (resumed) {
      runner.markRan();
      say(`resuming: step ${step} already has its tests and a recorded red check`);
    } else {
      // The headless test author cannot build, and without a build no Playwright server starts: the conveyor builds first.
      const build = buildIfStale(path.join(runDir(slug), "build-raw.log"));
      if (!build.ok) return stopAndFail("build-failed", build.lines);
      let brief: string | undefined;
      // A rerun after a stop (`tests-not-red`: the Step's latest red event failed) finds the test author's files in the
      // tree and its reports on disk. Red is judged on that tree first: when it holds, the tests are kept and no test author runs. When it does not, the test
      // author continues from the next attempt number (never over a report that exists), two tries per run.
      const reds = readEvents(slug).filter((e) => e.type === "red" && e.step === step);
      let first = reds.length > 0 && reds[reds.length - 1].outcome === "fail" ? lastTestsAttempt(slug, step) + 1 : 1;
      if (first > 1) {
        const again = run(cmdRed, [slug, String(step)]);
        if (again.ok) {
          runner.markRan();
          say(`resuming: step ${step} has tests from an earlier run and red holds on them`);
          first = 0;
        } else {
          const token = again.reason.split(" ")[0];
          if (!RED_RETRY.has(token)) return stopAndFail(again.reason, again.lines);
          runner.markRan();
          brief = writeBrief(slug, `red-${step}-a${first - 1}`, `The red check failed: ${again.reason}`, again.lines);
        }
      }
      for (let n = first, tries = 1; first > 0; n++, tries++) {
        worker("tests", n, brief);
        const red = run(cmdRed, [slug, String(step)]);
        if (red.ok) break;
        const token = red.reason.split(" ")[0];
        if (!RED_RETRY.has(token)) return stopAndFail(red.reason, red.lines);
        if (tries >= 2) return stopAndFail("tests-not-red", red.lines);
        brief = writeBrief(slug, `red-${step}-a${n}`, `The red check failed: ${red.reason}`, red.lines);
      }
    }

    // ---- implement ----
    const done = (station: string, n: number): boolean => ((r) => r?.status === "DONE" || conflictsOf(r).length > 0)(readJson<Report>(reportPath(slug, station, step, n)));
    if (resumed && done("fix", 2)) attempt = 2;
    else if (resumed && done("implement", 1)) say("resuming: the first implementation is already done");
    else worker("implement", 1);
  }

  // ---- gate, diagnosis, fix, risk review ----
  // What is left to try. Each answer to a failure is used at most once, so the loop ends.
  const locks = completionFix === undefined;
  const left = { code: attempt < 2, tests: readOldTests(slug, step).changes.length === 0 && readOldTests(slug, step).rejected !== true && completionFix === undefined, rerun: true };
  const fix = (title: string, lines: string[]): void => {
    attempt = 2;
    left.code = false;
    worker("fix", 2, writeBrief(slug, `fix-${step}-a2`, title, lines));
  };
  /** Runs what a diagnosis asks for: the old tests first, then the code. A choice that was used up already is the stop. */
  const act = (d: Diagnosis, output: string[]): void => {
    if (d.blocked) {
      say(`REPORT: ${d.report}`);
      return blocked("diagnose-blocked");
    }
    if (d.rerun) {
      left.rerun = false;
      return;
    }
    if ((d.code.length > 0 && !left.code) || (d.tests.length > 0 && !left.tests)) return stopAndFail(gateFailToken, [...d.lines, ...output]);
    if (d.tests.length > 0) {
      left.tests = false;
      const update = updateOldTests(slug, step, runner, d.tests, locks);
      if (!update.ok) return stopAndFail("test-update-failed", [...d.lines, ...update.why]);
    }
    if (d.code.length > 0) fix("The code is wrong: the diagnosis of each failing test, then the gate's output", codeBrief(d.code, output));
  };
  for (;;) {
    const conflicts = [1, 2].flatMap((n) => conflictsOf(readJson<Report>(reportPath(slug, n === 1 ? "implement" : "fix", step, n))));
    const since = Date.now();
    const gate = run(cmdGate, [slug, String(step), ...(completionFix === undefined ? [] : ["--completion-fix"]), ...(conflicts.length === 0 ? [] : ["--also-run", [...new Set(conflicts.map((c) => c.file))].join(",")])]);
    if (!gate.ok) {
      // A failed type check, build or manifest says itself what is wrong. A failed test does not: that is asked first.
      const testsFailed = gate.lines.some((l) => /^FAIL RUN .*playwright test/.test(l));
      // A locked test that was edited comes first: nothing else is judged, or renewed, on a test that was tampered with.
      const tampered = gate.lines.some((l) => l.startsWith("FAIL LOCKED"));
      if (testsFailed && !tampered && completionFix === undefined && (left.code || left.tests)) {
        const before = readJson<{ failingBefore?: string[] }>(redPath(slug, step))?.failingBefore ?? [];
        const notes = [
          ...before.map((t) => `Failed before this Step had any code: ${t}`),
          ...conflicts.map((c) => `The implementer says its code contradicts: ${c.file} | ${c.test}: ${c.why}`),
        ];
        act(diagnose({ slug, step, runner, title: gate.reason, output: gate.lines, failing: failingInGate(slug, since), notes, rerunLeft: left.rerun }), gate.lines);
        continue;
      }
      if (!left.code) return stopAndFail(gateFailToken, gate.lines);
      fix(`The gate failed: ${gate.reason}`, gate.lines);
      continue;
    }
    const g = readJson<GateFile>(gatePath(slug, step));
    if (g === null) return stopAndFail("gate-unreadable", gate.lines);
    if (g.tier !== "high" && g.escalate.length === 0) break;
    const input = writeRiskReviewInput(slug, step); // the diff itself: the headless reviewer cannot run git
    const review = run(cmdDispatch, ["risk-review", slug, String(step), "--attempt", String(attempt), "--brief", input]);
    if (!review.ok) return stopAndFail(review.reason === "review-incomplete" ? "review-incomplete" : "station-fault", review.lines);
    const file = reportPath(slug, "risk-review", step, attempt);
    const report = readJson<Report>(file);
    if (report?.status === "PASS") break;
    if (!left.code) return stopAndFail("risk-review-failed", findingLines(report));
    // A rejected change to an old test is put back: the test stands, and it is the code that must meet it.
    const changedOld = readOldTests(slug, step).changes.map((c) => c.file);
    const rejected = (report?.findings ?? []).some((f) => f.severity === "blocking" && changedOld.includes(f.file));
    if (rejected) restoreOldTests(slug, step, locks);
    fix(rejected ? "The risk review rejected the change to an old test, which was put back: the code must pass it as it is" : "The risk review found problems", findingLines(report));
  }

  // ---- commit ----
  const commit = run(cmdCommit, [slug, String(step), "--attempt", String(attempt), ...(noPush ? ["--no-push"] : []), ...(completionFix === undefined ? [] : ["--completion-fix"])]);
  if (!commit.ok) return stopAndFail(commit.reason, commit.lines);
  return `${commit.reason} (attempt ${attempt})`;
}
