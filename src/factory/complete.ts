// `factory complete <slug> --verify | --finish`: Completion, with its limits in code. Two commands because the
// orchestrator agent writes `.run-logs/<slug>/completion.md` (a summary only it has) between them.
//
//   --verify  Needs every Step committed. The build and the feature's own e2e spec (`npm run -s verify`, output in
//             briefs/completion.txt), then the older specs the slice can break (olderTests.ts, into the same file), then the
//             feature review (`dispatch feature-review`, with the conveyor's `briefs/feature-review-input.md` index (digest path, changed
//             files, part list; the slice's diff is in `-<k>.md` parts) as its brief; its `read` must list the index and every
//             part or the review is `review-incomplete`; log.md is rendered first, for the reviewer).
//             Whatever fails is recorded with its evidence and the command ends: `completion-e2e-failed`,
//             `feature-review-failed`, ... Nothing is fixed here. The factory-orchestrator decides (`decide`), sends whom it wants
//             (`send <station> <slug> <last Step>`) and runs `complete --verify` again, which first has what they left in the
//             tree gated, reviewed and committed (`step <last> --completion-fix`) and then starts over. Such a fix may change the
//             files of any Step of the slice (never a file no Step lists). The limits are in ledger.ts.
//   --finish  Needs completion.md (REFUSED `completion-summary-missing`) and a passed review of the code as it is
//             (REFUSED `completion-not-verified`: the last `review-pass` event, which records the HEAD it reviewed,
//             must be at or after the slug's last `feat(`/`fix(` commit). Renders log.md and commits it with
//             events.jsonl as `docs(<slug>): mark implementation complete`, then pushes (unless `--no-push`; a
//             rejected push is stop `push-rejected`). A completion fix made after that commit gets the log
//             rendered and committed again (`chore(<slug>): factory log after a completion fix`).
// `--pr` makes a stop open a draft pull request, as `step --pr` does; `--no-push` turns it and every push off.

import fs from "node:fs";
import path from "node:path";
import { cmdDispatch } from "./dispatch";
import { clearStop, ledgerOf, requireDecision } from "./ledger";
import { failingTests, runOlderTests, type Failing } from "./olderTests";
import { sliceBase, writeFeatureReviewInput } from "./reviewInput";
import { findingLines, type Report } from "./runner";
import { commitBookkeeping } from "./gates";
import { writeLog } from "./log";
import { appendEvent, capture, changedPaths, checkSlug, committedSteps, git, isNoise, lastFeatureAttempt, parseArgs, pushHead, readEvents, readJson, refuse, requireWorkBranch, runDir, say, sh, takeLock } from "./lib";
import { listSteps, specPath } from "./spec";
import { failWithStop } from "./stop";
import { cmdStep } from "./step";

const tailOf = (file: string): string[] => {
  try {
    return fs.readFileSync(file, "utf8").split("\n").slice(-150);
  } catch {
    return [`(${file} could not be read)`];
  }
};

export function cmdComplete(args: string[]): string {
  const p = parseArgs(args, [], ["verify", "finish", "pr", "no-push"]);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  if (p.bools.has("verify") === p.bools.has("finish")) return refuse("need-exactly-one-of---verify-and---finish");
  const steps = listSteps(slug);
  if (steps === null || steps.length === 0) return refuse(`no-section-8-in-${specPath(slug)}`);
  const done = committedSteps(slug);
  const open = steps.filter((s) => !done.has(s));
  if (open.length > 0) return refuse(`steps-not-committed ${open.join(",")}`);
  const last = steps[steps.length - 1];
  const branch = requireWorkBranch();
  takeLock();
  fs.mkdirSync(path.join(runDir(slug), "briefs"), { recursive: true });
  const noPush = p.bools.has("no-push");
  const pr = p.bools.has("pr") && !noPush;
  const stop = (reason: string, lines: string[]): never => failWithStop(slug, reason, lines, { detailName: `stop-detail-completion-${reason}`, branch: pr ? branch : null, step: last, where: "completion" });

  if (p.bools.has("finish")) return finish(slug, noPush, stop);

  requireDecision(slug, "completion");
  clearStop(slug); // a resumed run is no longer stopped (--finish removes it only once it has checked)
  const record = (outcome: string): void => appendEvent({ type: "completion", slug, step: last, outcome });

  // ---- what the workers sent since the last failure left in the tree: checked and committed like any Step's work ----
  if (ledgerOf(slug, "completion").history.length > 0 && changedPaths().some((f) => !isNoise(slug, f))) {
    say("the tree has work done since the failure: it is gated, reviewed and committed first");
    const c = capture(() => cmdStep([slug, String(last), "--completion-fix", ...(p.bools.has("pr") ? ["--pr"] : []), ...(noPush ? ["--no-push"] : [])]));
    if (c.finish !== null) throw c.finish; // `step` has recorded it already
  }

  const briefsDir = path.join(runDir(slug), "briefs");

  /** The build and the feature's own spec, never the full suite. True when the command exited 0. */
  const verify = (): { ok: boolean; file: string; report: string } => {
    const file = path.join(briefsDir, "completion.txt");
    const log = path.join(runDir(slug), "completion-raw.log");
    const r = sh("npm", ["run", "-s", "verify", "--", "--log", log, `npm run build && npx playwright test e2e/${slug}.spec.ts`], { timeout: 90 * 60_000 });
    const text = (r.stdout ?? "") + (r.stderr ?? "");
    fs.writeFileSync(file, text);
    say(`completion run: exit ${r.status} (${file})`);
    for (const l of text.split("\n").filter((x) => /^(EXIT|\[)/.test(x)).slice(0, 20)) say(l);
    return { ok: r.status === 0, file, report: log.replace(/\.log$/, ".playwright.json") };
  };

  const named = (failing: Failing[]): string[] => failing.map((f) => `Failing: ${f.file} "${f.title}"`);
  const since = (): string => `Every Step of the slice is committed; the commit before the slice is ${sliceBase(slug)}.`;

  // ---- the build, the feature's own e2e spec, then the older specs the slice can break ----
  const own = verify();
  if (!own.ok) return stop("completion-e2e-failed", ["The build or the feature's own e2e spec fails now that every Step is done.", since(), ...named(failingTests(own.report)), `The end of its output (${own.file}):`, ...tailOf(own.file)]);
  // Its output joins the digest of the own spec's run, so the review reads both.
  const older = runOlderTests(slug);
  fs.appendFileSync(own.file, `\n${older.lines.join("\n")}\n`);
  if (older.before.length > 0) record(`older-failed-before:${older.before.length}`);
  say(`older specs: ${older.specs.length} run, ${older.failing.length} failing, ${older.before.length} failing before this slice too`);
  if (!older.ok) return stop("completion-e2e-failed", ["The feature's own e2e spec passes. Older tests that this slice can break fail.", since(), ...named(older.failing), `The end of the output (${own.file}):`, ...tailOf(own.file)]);
  record("e2e-pass");

  // ---- the feature review ----
  const attempt = lastFeatureAttempt(slug, "feature-review") + 1;
  writeLog(slug); // the reviewer reads log.md (the events, the decisions); completion.md joins it at --finish
  const input = writeFeatureReviewInput(slug, own.file); // the diff itself: the headless reviewer cannot run git
  const c = capture(() => cmdDispatch(["feature-review", slug, "--attempt", String(attempt), "--brief", input, "--once"]));
  if (c.finish !== null) {
    if (c.finish.verdict === "REFUSED") throw c.finish;
    return stop(c.finish.reason, ["The e2e tests pass. The feature reviewer gave no usable answer.", ...c.lines]);
  }
  const file = path.join(runDir(slug), "reports", `feature-review-feature-a${attempt}.json`);
  const report = readJson<Report>(file);
  if (report === null) return stop("report-unreadable", [file]);
  if (report.status !== "PASS") return stop("feature-review-failed", ["The e2e tests pass. The feature reviewer rejected the slice:", ...findingLines(report), `The review in full: ${file}`, `What it was given to read: ${input}`]);
  // The review passed the code as it stands now: the HEAD is recorded, and --finish holds the run to it.
  appendEvent({ type: "completion", slug, step: last, outcome: "review-pass", detail: git(["rev-parse", "HEAD"]).out.trim() });
  return "the e2e spec and the feature review pass; write .run-logs/<slug>/completion.md, then run complete --finish";
}

/** The newest commit of the slug whose subject matches `re` (an extended regex over the subject line), or "". */
const newest = (re: string): string => git(["rev-list", "-1", "-E", `--grep=${re}`, "HEAD"]).out.trim();
const isAncestor = (a: string, b: string): boolean => git(["merge-base", "--is-ancestor", a, b]).status === 0;

function finish(slug: string, noPush: boolean, stop: (reason: string, lines: string[]) => never): string {
  const summary = path.join(runDir(slug), "completion.md");
  let text = "";
  try {
    text = fs.readFileSync(summary, "utf8");
  } catch {
    /* none */
  }
  if (text.trim() === "") return refuse("completion-summary-missing");

  // The feature review must have passed the code as it is: its recorded HEAD is at or after the last code commit.
  const code = newest(`^(feat|fix)\\(${slug}\\): `);
  const passes = readEvents(slug).filter((e) => e.type === "completion" && e.outcome === "review-pass" && typeof e.detail === "string" && e.detail !== "");
  const reviewed = passes.length === 0 ? "" : String(passes[passes.length - 1].detail);
  const verified = reviewed !== "" && git(["cat-file", "-e", `${reviewed}^{commit}`]).status === 0 && (code === "" || isAncestor(code, reviewed));
  if (!verified) return refuse("completion-not-verified");
  fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true }); // a resumed run is no longer stopped

  const mark = newest(`^docs\\(${slug}\\): mark implementation complete`);
  // The commit that last recorded the run: the mark, or the log refresh after a completion fix.
  const recorded = newest(`^(docs\\(${slug}\\): mark implementation complete|chore\\(${slug}\\): factory log after a completion fix)`);
  let committed: string;
  if (mark === "") {
    // Rendered from events.jsonl and completion.md, so it is the one commit that carries the run's record.
    const sha = commitBookkeeping(slug, { subject: `docs(${slug}): mark implementation complete`, stage: "complete", allowEmpty: true });
    committed = `committed ${sha}`;
  } else if (code !== "" && recorded !== "" && !isAncestor(code, recorded)) {
    // A completion fix came after the commit that recorded the run: the log and the events are rendered again.
    const sha = commitBookkeeping(slug, { subject: `chore(${slug}): factory log after a completion fix`, stage: "complete", allowEmpty: true });
    committed = `committed ${sha} (log renewed after a completion fix)`;
  } else {
    say("the `mark implementation complete` commit exists already");
    committed = "already committed";
  }
  if (noPush) return `${committed} (not pushed)`;
  if (!pushHead()) return stop("push-rejected", ["the push was rejected (git's reason is printed above)"]);
  return `${committed} and pushed`;
}
