// Why a test fails, asked before anything is retried. A failing test used to mean one thing to the conveyor, "fix the code", so an
// old test that a Decision had made obsolete cost a fix that could not work, a stop and a rebuilt Step. Now a read-only worker
// (station `diagnose`) says for each failing test why it fails and what to do next, and the conveyor runs that:
//
//   fix-code      the code is wrong (a regression is this too)         -> the implementer, briefed with the reason
//   replace-test  a Decision contradicts what an old test checks        -> the test author changes that test only (`test-update`)
//   remove-test   a Decision removed the behaviour the test checks      -> the same
//   repair-test   what it checks still holds, how it gets there broke   -> the same; its title and assertions may not move
//   revise-spec   the spec does not settle it                           -> BLOCKED, so `revise` has the spec writer decide
//   rerun         timing or the environment                             -> the same tests once more, once
//
// The worker chooses; the conveyor holds the choice to three rules it can check itself. A test may only be replaced or removed
// with a Decision that is in the spec. The test author may touch only the tests the diagnosis named (testChecks.ts). And every
// such change goes to the risk review, which can reject it (`restoreOldTests`).

import fs from "node:fs";
import path from "node:path";
import { relock } from "./locks";
import { appendEvent, bookkeeping, git, isNoise, readJson, runDir, say, walkPlaywright, writeBrief, type PwSuite } from "./lib";
import { citesDecision, isE2ePath, readOldTests, writeOldTests, type OldTestChange } from "./oldTests";
import { reportFileOf, type Report, type Runner } from "./runner";
import { specPath } from "./spec";
import { declares, scopeViolations, testBlocks } from "./testChecks";
import { dirtySnapshot, strayChanges } from "./tree";

export type Action = "fix-code" | "replace-test" | "remove-test" | "repair-test" | "revise-spec" | "rerun";
export type Failing = { title: string; file: string };
export type Finding = { test: string; file: string; action: Action; why: string; decision?: string; instructions: string };
/** What to do next. `blocked` is the report `revise` is given; the other three can all be needed at once (`rerun` only alone). */
export type Diagnosis = { report: string; code: Finding[]; tests: Finding[]; blocked: boolean; rerun: boolean; lines: string[] };

type DiagnosisReport = Report & { failures?: Finding[] };

/** The next free attempt number of a Step's station. */
function nextAttempt(slug: string, station: string, step: number): number {
  let n = 1;
  while (fs.existsSync(reportFileOf(slug, station, step, n))) n++;
  return n;
}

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

/** The answer held to the rules the conveyor can check: a finding that breaks one gets the action that is safe instead. */
function settle(slug: string, f: Finding, rerunLeft: boolean, base: string): Finding {
  const spec = fs.readFileSync(specPath(slug), "utf8");
  const changesTest = f.action === "replace-test" || f.action === "remove-test" || f.action === "repair-test";
  const instead = (action: Action, note: string): Finding => {
    say(`diagnosis of "${f.test}": ${f.action} becomes ${action} (${note})`);
    return { ...f, action, why: `${f.why} [the conveyor: ${note}]` };
  };
  if ((f.action === "replace-test" || f.action === "remove-test") && !citesDecision(spec, f.decision ?? "")) return instead("revise-spec", "no Decision of the spec is cited that contradicts the test");
  // Only an older test can be obsolete. One this work wrote itself follows the spec's test row: the two disagree in the spec.
  if ((f.action === "replace-test" || f.action === "remove-test") && isE2ePath(f.file) && !declares(git(["show", `${base}:${f.file}`]).out, f.test)) return instead("revise-spec", "the test is this work's own, so its test row and the Decision disagree");
  if (changesTest && !(isE2ePath(f.file) && fs.existsSync(f.file) && declares(fs.readFileSync(f.file, "utf8"), f.test))) return instead("fix-code", `no such test in ${f.file}`);
  if (f.action === "rerun" && !rerunLeft) return instead("fix-code", "it failed again when it was run again");
  return f;
}

/** Sends the diagnosing worker and turns its answer into what to do next. `failing` is what the run's own report names; a test
 *  the answer leaves out is the code's to fix. `base` is the commit the work started from (HEAD for a Step). */
export function diagnose(o: { slug: string; step: number; runner: Runner; title: string; output: string[]; failing: Failing[]; notes: string[]; rerunLeft: boolean; base?: string }): Diagnosis {
  const { slug, step } = o;
  const n = nextAttempt(slug, "diagnose", step);
  const facts = [
    ...(o.failing.length > 0 ? ["Failing tests:", ...o.failing.map((f) => `- ${f.file} | ${f.title}`), ""] : []),
    ...o.notes,
    ...(o.notes.length > 0 ? [""] : []),
    "Output:",
    ...o.output.slice(-110),
  ];
  const brief = writeBrief(slug, `diagnose-${step}-a${n}`, `Why does this fail? ${o.title}`, facts);
  const report = reportFileOf(slug, "diagnose", step, n);
  const answer = o.runner.worker(["diagnose", slug, String(step), "--attempt", String(n), "--brief", brief], report) as DiagnosisReport;
  const found = (answer.failures ?? []).map((f) => settle(slug, f, o.rerunLeft, o.base ?? "HEAD"));
  for (const f of o.failing) {
    if (answer.status !== "BLOCKED" && !found.some((x) => x.file === f.file && (x.test === f.title || x.test.includes(f.title)))) found.push({ test: f.title, file: f.file, action: "fix-code", why: "the diagnosis does not mention it", instructions: "Find out why it fails and fix the code." });
  }
  const lines = found.map((f) => `${f.action} ${f.file} "${f.test}": ${f.why}`);
  for (const l of lines) say(`DIAGNOSIS ${l}`);
  for (const f of found) appendEvent({ type: "diagnosis", slug, step, station: "diagnose", attempt: n, outcome: f.action, detail: `${f.file} ${f.test}`.slice(0, 200) });
  return {
    report,
    code: found.filter((f) => f.action === "fix-code"),
    tests: found.filter((f) => f.action.endsWith("-test")),
    blocked: answer.status === "BLOCKED" || found.length === 0 || found.some((f) => f.action === "revise-spec"),
    rerun: found.length > 0 && found.every((f) => f.action === "rerun"),
    lines: lines.length > 0 ? lines : [answer.summary ?? "the diagnosis names no test"],
  };
}

/** The implementer's brief: the reason for each failure first, then the output it comes from. */
export const codeBrief = (code: Finding[], output: string[]): string[] => [...code.flatMap((f) => [`${f.file} "${f.test}"`, `  why: ${f.why}`, `  do: ${f.instructions}`]), "", ...output.slice(-110)];

const SUPPORT = /^e2e\/support\//;

/**
 * Has the test author change the old tests a diagnosis named, and nothing else. A result that goes further is put back and tried
 * once more; when that fails too the answer is not `ok` and `why` has the reasons. A change that holds is recorded (its files count as
 * the Step's own from here on) and the lock is renewed.
 */
export function updateOldTests(slug: string, step: number, runner: Runner, tests: Finding[], lock: boolean): { ok: boolean; why: string[] } {
  const record = readOldTests(slug, step);
  const files = [...new Set(tests.map((t) => t.file))];
  const repairs = tests.some((t) => t.action === "repair-test");
  let why: string[] = [];
  for (let tries = 1; tries <= 2; tries++) {
    const dirtyBefore = dirtySnapshot();
    const was = snapshotE2e();
    const n = nextAttempt(slug, "test-update", step);
    const brief = writeBrief(slug, `test-update-${step}-a${n}`, "Change these old tests, and nothing else", [
      ...tests.flatMap((t) => [`${t.action} ${t.file} "${t.test}"`, `  why: ${t.why}`, ...(t.decision === undefined || t.decision === "" ? [] : [`  decision: ${t.decision}`]), `  do: ${t.instructions}`]),
      ...(why.length > 0 ? ["", "Your last answer was put back because:", ...why.map((w) => `- ${w}`)] : []),
    ]);
    const report = runner.worker(["test-update", slug, String(step), "--attempt", String(n), "--brief", brief], reportFileOf(slug, "test-update", step, n));
    const now = snapshotE2e();
    const touched = [...new Set([...was.keys(), ...now.keys()])].filter((f) => was.get(f) !== now.get(f));
    const allowed = (f: string): boolean => files.includes(f) || (repairs && SUPPORT.test(f));
    const outside = strayChanges(dirtyBefore, [...touched, ...bookkeeping(slug)]).filter((f) => !isNoise(slug, f));
    why = [
      ...(report.status === "BLOCKED" ? [report.summary ?? "the test author was blocked"] : []),
      ...[...touched.filter((f) => !allowed(f)), ...outside].map((f) => `${f} was changed, and the diagnosis does not name it`),
      ...files.flatMap((f) => scopeViolations(was.get(f) ?? "", now.get(f) ?? "", tests.filter((t) => t.file === f).map((t) => ({ title: t.test, action: t.action as OldTestChange["action"] }))).map((v) => `${f}: ${v}`)),
    ];
    if (why.length === 0) {
      for (const f of touched) if (!(f in record.before)) record.before[f] = was.get(f) ?? null;
      record.changes.push(...tests.map((t) => ({ title: t.test, action: t.action as OldTestChange["action"], file: t.file, decision: t.decision ?? "", why: t.why })));
      writeOldTests(slug, step, record);
      // The test author cannot delete a file: one whose last test was removed goes here.
      for (const f of files) if (testBlocks(now.get(f) ?? "").tests.length === 0) fs.rmSync(f, { force: true });
      if (lock) relock(slug, step, touched);
      return { ok: true, why };
    }
    for (const w of why) say(`test-update: ${w}`);
    for (const f of touched) putBack(f, was.get(f));
    // A file outside e2e/ cannot be put back from here (its text before is not known), so no second try is built on it.
    if (report.status === "BLOCKED" || outside.length > 0) break;
  }
  return { ok: false, why };
}

/** Every file under e2e/ with its text. */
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

function putBack(file: string, text: string | null | undefined): void {
  if (text == null) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, text);
}

/** Puts back every old test the conveyor had changed in this Step, after a review that rejected one: from here they count as
 *  regressions of the code. */
export function restoreOldTests(slug: string, step: number, lock: boolean): void {
  const { before } = readOldTests(slug, step);
  for (const [f, text] of Object.entries(before)) putBack(f, text);
  writeOldTests(slug, step, { changes: [], before: {}, rejected: true });
  if (lock) relock(slug, step, Object.keys(before));
  say(`put back: ${Object.keys(before).join(", ")}`);
}

/** The Playwright reports the gate's runs wrote since `since`: their failing tests. */
export function failingInGate(slug: string, since: number): Failing[] {
  const dir = runDir(slug);
  const reports = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /^run-\d+\.playwright\.json$/.test(f)).map((f) => path.join(dir, f));
  const all = reports.filter((f) => fs.statSync(f).mtimeMs >= since).flatMap(failingTests);
  return all.filter((x, i) => all.findIndex((y) => y.title === x.title && y.file === x.file) === i);
}
