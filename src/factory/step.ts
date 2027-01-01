// `factory step <slug> <N>`: one task end to end, as long as everything passes:
//
//   [build when .next is stale] -> tests (test author) -> red -> implement -> gate -> [risk review] -> commit
//
// That path is fixed. What happens after a failure is not decided here: whatever fails (a worker that timed out, gave no
// usable answer or says it is blocked, a red check, the gate, the review, the commit), the command stops, records what went wrong in
// plain words with the evidence (`stop.md`, a `stop` event) and ends. Nothing is retried, diagnosed or fixed. The
// factory-orchestrator decides (`decide`), has it done (`send`, `revise`, `discard`, ...) and runs `step` again, which
// judges the result with the same checks. ledger.ts holds the limits: a failure nobody decided is REFUSED `needs-a-decision`.
//
// A Step whose Files add or change no e2e/ file (a docs Step) skips the build check, tests and red: implement -> gate -> ...
//
// `--completion-fix`: the Step is already committed and workers sent since have left changes in the tree: gate, risk review when the
// gate asks for it, and a commit `fix(<slug>): step <N> completion fix`. `complete --verify` calls it.
//
// BLOCKED (a worker says it cannot do its task) ends with exit 3, any other failure with FAIL; both are recorded the same
// way. Any REFUSED of a chained command after a worker has run is a stop too (`refused-<token>`), since the work exists and
// the run ended. With `--pr` a draft pull request into develop is opened once the orchestrator's decisions are used up, not before.
//
// Running it again (nothing is repeated that already holds):
//   - the Step has a `Factory-Step: <slug>/<N>` trailer in the branch history: OK `already-done`, nothing is run;
//   - red passed under the spec.md that is on disk now, and a tests report is DONE: no test author, no red check;
//   - a DONE tests report and no passed red check: red judges the tests in the tree, no test author is sent;
//   - a DONE implement or fix report after that red check: no implementer is sent, the gate judges the tree;
//   - `--as-is`: the worker whose turn it is is not sent, whatever its reports say: the checks judge the tree as it is;
//   - the gate and the review always run again, since a verdict is only worth something for the tree it ran on.

import fs from "node:fs";
import path from "node:path";
import { lineOf, readDecisions, verdictOf } from "./decisions";
import { cmdDispatch } from "./dispatch";
import { createRunner, findingLines, nextAttempt, reportFileOf, reportsOf, type Report } from "./runner";
import { writeRiskReviewInput } from "./reviewInput";
import { buildIfStale, cmdCommit, cmdGate, cmdRed, gatePath, redPath, type GateFile } from "./gates";
import { clearStop, requireDecision, type Where } from "./ledger";
import { blocked, checkSlug, checkStep, committedSteps, lastAttempt, parseArgs, readEvents, readJson, refuse, requireWorkBranch, runDir, say, takeLock } from "./lib";
import { readStep, specHash, specPath } from "./spec";
import { failWithStop, recordFailure } from "./stop";

type Conflict = { file: string; test: string; why: string };
type Implemented = Report & { testConflicts?: Conflict[] };
/** The tests an implementer says its finished code contradicts (`testConflicts`). */
const conflictsOf = (r: Implemented | null): Conflict[] => r?.testConflicts ?? [];

/** The Step's latest red check: `holds` when it passed under the spec.md that is on disk now, `old` when it passed under another. */
function lastRed(slug: string, step: number): "holds" | "old" | "failed" | "none" {
  const last = readEvents(slug).filter((e) => e.type === "red" && e.step === step).at(-1);
  if (last === undefined) return "none";
  if (last.outcome !== "pass") return "failed";
  const now = specHash(slug);
  return now !== null && typeof last.detail === "string" && last.detail.includes(`spec=${now}`) ? "holds" : "old";
}

export function cmdStep(args: string[]): string {
  const p = parseArgs(args, [], ["no-push", "pr", "completion-fix", "as-is"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  if (p.positional.length > 2) refuse("too-many-arguments");
  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  // A Step whose Files add or change no test file (a docs Step, a compiler-only Step) has no tests to write and nothing
  // a red check could prove: it goes straight to implement and the gate, which still runs its Verify commands.
  const writesTests = info.files.some((f) => /^e2e\//.test(f.path) && (f.verb === "add" || f.verb === "change"));
  const completionFix = p.bools.has("completion-fix");
  const asIs = p.bools.has("as-is");
  const noPush = p.bools.has("no-push");
  const where: Where = completionFix ? "completion" : step;

  // Refused up front: the whole run would end in a refused commit otherwise.
  const branch = requireWorkBranch();
  const prBranch = p.bools.has("pr") && !noPush ? branch : null;
  takeLock();
  fs.mkdirSync(path.join(runDir(slug), "briefs"), { recursive: true });

  // Decisions keep what was asked (docs/factory/decisions.md): before already-done and before any worker. Only the owner can
  // settle this one, so it is no failure of the Step and has no count.
  const decisions = readDecisions([slug]);
  const narrows = verdictOf(decisions);
  if (narrows !== null) {
    const lines = decisions.items.filter((n) => n.malformed || n.forbidden).map(lineOf);
    if (narrows === "narrows-done") lines.push(`Only the owner can drop part of the definition of done. Answer with a ruling (/spec-this ${slug} revise) or amend the intent's §6.`);
    return failWithStop(slug, narrows, lines, { detailName: `stop-detail-${step}`, branch: prBranch, step: null, attempt: null });
  }

  if (!completionFix && committedSteps(slug).has(step)) return "already-done";
  if (completionFix && !committedSteps(slug).has(step)) return refuse("step-not-committed");
  requireDecision(slug, where);
  clearStop(slug);

  // Once a worker has run (or, on a resume, once earlier workers' files are in the tree) any REFUSED of a chained command
  // is a stop and not a plain refusal, since the work would otherwise be left behind with no word of it.
  const o = { detailName: `stop-detail-${step}`, branch: prBranch, step, where };
  const name = completionFix ? `The fix after step ${step}` : `Step ${step}`;
  const stopAndFail = (reason: string, lines: string[]): never => failWithStop(slug, reason, [`${name} of \`${slug}\` failed: ${reason}`, ...lines], o);
  const runner = createRunner(stopAndFail, { once: true });
  const run = runner.run;

  /** One worker. A fault ends the run; BLOCKED ends it with exit 3. */
  const worker = (station: string): void => {
    const attempt = nextAttempt(slug, station, step);
    const file = reportFileOf(slug, station, step, attempt);
    const report = runner.worker([station, slug, String(step), "--attempt", String(attempt)], file) as Implemented;
    // An implementer blocked only by tests it may not change has written its code: the gate runs those tests and says what fails.
    if (report.status !== "BLOCKED" || conflictsOf(report).length > 0) return;
    say(`REPORT: ${file}`);
    recordFailure(slug, "worker-blocked", [`${name} of \`${slug}\` stopped: the ${station} worker says it cannot do its task.`, ...findingLines(report), `Its report: ${file}`], o);
    return blocked(`${station}-blocked`);
  };
  const judgeRed = (): void => {
    const red = run(cmdRed, [slug, String(step)]);
    if (!red.ok) return stopAndFail(red.reason, ["The red check must see every new test fail before the code exists.", ...red.lines]);
  };
  const implemented = (): Implemented[] => ["implement", "fix"].flatMap((s) => reportsOf<Implemented>(slug, s, step)).flatMap((r) => (r.report === null ? [] : [r.report]));

  if (completionFix) runner.markRan();
  else {
    // ---- tests and red ----
    const red = lastRed(slug, step);
    const written = reportsOf(slug, "tests", step).some((r) => r.report?.status === "DONE");
    const held = !writesTests || (red === "holds" && (written || asIs));
    if (!writesTests) {
      runner.markRan();
      say(`step ${step} names no test file: no test author and no red check`);
    } else if (held) {
      runner.markRan();
      say(`resuming: step ${step} already has its tests and a recorded red check`);
    } else {
      if (red !== "old" && (written || asIs)) {
        runner.markRan();
        say(`resuming: step ${step} has tests in the tree; the red check judges them`);
      } else {
        // The headless test author cannot build, and without a build no Playwright server starts: the conveyor builds first.
        const build = buildIfStale(path.join(runDir(slug), "build-raw.log"));
        if (!build.ok) return stopAndFail("build-failed", ["The build before the test author failed.", ...build.lines]);
        worker("tests");
      }
      judgeRed();
    }

    // ---- implement ----
    if (held && (asIs || implemented().some((r) => r.status === "DONE" || conflictsOf(r).length > 0))) say("resuming: the code is in the tree; the gate judges it");
    else worker("implement");
  }

  // ---- gate ----
  const conflicts = implemented().flatMap(conflictsOf);
  const gate = run(cmdGate, [slug, String(step), ...(completionFix ? ["--completion-fix"] : []), ...(conflicts.length === 0 ? [] : ["--also-run", [...new Set(conflicts.map((c) => c.file))].join(",")])]);
  if (!gate.ok) {
    const before = completionFix ? [] : (readJson<{ failingBefore?: string[] }>(redPath(slug, step))?.failingBefore ?? []);
    return stopAndFail(gate.reason, [
      "The gate did not pass.",
      ...before.map((t) => `This test failed before the Step had any code: ${t}`),
      ...conflicts.map((c) => `The implementer said its code contradicts this test: ${c.file} | ${c.test}: ${c.why}`),
      "Its output:",
      ...gate.lines,
    ]);
  }
  const g = readJson<GateFile>(gatePath(slug, step));
  if (g === null) return stopAndFail("gate-unreadable", gate.lines);

  // ---- risk review ----
  let attempt = Math.max(1, lastAttempt(slug, step));
  if (g.tier === "high" || g.escalate.length > 0) {
    attempt = nextAttempt(slug, "risk-review", step);
    const input = writeRiskReviewInput(slug, step); // the diff itself: the headless reviewer cannot run git
    const review = run(cmdDispatch, ["risk-review", slug, String(step), "--attempt", String(attempt), "--brief", input, "--once"]);
    if (!review.ok) return stopAndFail(review.reason, ["The gate passed. The risk reviewer gave no usable answer.", ...review.lines]);
    const file = reportFileOf(slug, "risk-review", step, attempt);
    const report = readJson<Report>(file);
    if (report?.status !== "PASS") return stopAndFail("risk-review-failed", ["The gate passed. The risk reviewer rejected the work:", ...findingLines(report), `The review in full: ${file}`, `What it was given to read: ${input}`]);
  }

  // ---- commit ----
  const commit = run(cmdCommit, [slug, String(step), "--attempt", String(attempt), ...(noPush ? ["--no-push"] : []), ...(completionFix ? ["--completion-fix"] : [])]);
  if (!commit.ok) return stopAndFail(commit.reason, ["The checks passed. The commit or the push failed.", ...commit.lines]);
  return `${commit.reason} (attempt ${attempt})`;
}
