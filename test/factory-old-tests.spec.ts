// Node only: tests that stop being right. A test author the factory-orchestrator sends after the code (src/factory/send.ts), the
// lock on a Step's tests, old tests a Step retires, and the older specs a slice can break. The gate and `verify` are the real ones; the workers are stubs,
// and so is Playwright: its stub reads each test's assertions and checks them against the files, so a test passes or fails
// for what the code says.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { affectedBy } from "../src/factory/affected";
import { ROOT, decided, send, stopFile, events, expectValidEvents, factory, git, makeRepo, plan, stations, subjects, write, type Fixture } from "./support/factory-fixtures";

const SPEC = `# Demo

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| The button | E2E-01 |

## 2. Decisions

- D4 — The button says Keep, not Save [auto]

## 3. Contract

Nothing.

## 4. Test rows

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | The button | e2e | none | none | a thing is there |

## 8. Steps

### Step 1 — the button says Keep

- **Tests:** E2E-01
- **Files:**
  - add \`src/a.ts\`
  - change \`src/b.ts\`
  - add \`e2e/demo.spec.ts\`
- **Risk:** low — small
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts e2e/old.spec.ts --workers=1\` → 0 failed
- **Stop-if:** none
`;

const t = (title: string, file: string, text: string, not = ""): string => `test("${title}", () => { expect(read("${file}")).${not}toContain("${text}"); });\n`;
const OLD_SAVE = t("E2E-90: the button says Save", "src/b.ts", "Save");
const OLD_OTHER = t("E2E-91: b is exported", "src/b.ts", "export");
const OLD = OLD_SAVE + OLD_OTHER;
const NEW_KEEP = t("E2E-90: the button says Keep", "src/b.ts", "Keep");
const DEMO = t("E2E-01: a thing is there", "src/a.ts", "thing");

// A test passes when each of its assertions is true of the files. FLAKE_ONCE names a file whose first run fails whatever it says, once.
const NPX = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const gi = args.findIndex((a) => a === "--grep" || a === "-g");
const grep = gi >= 0 ? new RegExp(args[gi + 1]) : null;
fs.appendFileSync(path.join(process.env.STUB_DIR, "playwright.jsonl"), JSON.stringify(args) + "\\n");
let bad = 0;
const suites = [];
for (const file of args.filter((a) => /^e2e\\/.*\\.ts$/.test(a))) {
  const specs = [];
  const flaked = path.join(process.env.STUB_DIR, "flaked");
  const flake = process.env.FLAKE_ONCE === file && fs.existsSync("src/a.ts") && !fs.existsSync(flaked);
  fs.readFileSync(file, "utf8").split("\\n").forEach((l, i) => {
    const m = /test\\("([^"]+)"/.exec(l);
    if (!m || (grep && !grep.test(m[1]))) return;
    let ok = !flake;
    for (const a of l.matchAll(/expect\\(read\\("([^"]+)"\\)\\)\\.(not\\.)?toContain\\("([^"]+)"\\)/g)) {
      const has = fs.existsSync(a[1]) && fs.readFileSync(a[1], "utf8").includes(a[3]);
      if (has === Boolean(a[2])) ok = false;
    }
    if (!ok) bad++;
    specs.push({ title: m[1], line: i + 1, file: path.basename(file), tests: [{ status: ok ? "expected" : "unexpected" }] });
  });
  if (flake) fs.writeFileSync(flaked, "");
  suites.push({ file: path.basename(file), specs });
}
if (process.env.VERIFY_PLAYWRIGHT_JSON) fs.writeFileSync(process.env.VERIFY_PLAYWRIGHT_JSON, JSON.stringify({ suites, errors: [] }));
process.exit(bad > 0 ? 1 : 0);
`;

/** A repository with an older feature (src/b.ts says Save, e2e/old.spec.ts checks it), the real gate and the real verify. */
function repo(spec = SPEC, old = OLD): Fixture {
  const f = makeRepo();
  const tsx = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const pkg = JSON.parse(fs.readFileSync(path.join(f.dir, "package.json"), "utf8")) as { scripts: Record<string, string> };
  pkg.scripts["check:task"] = `bash ${path.join(ROOT, "src/sh/check-task.sh")}`;
  pkg.scripts.verify = `node ${tsx} ${path.join(ROOT, "src/verify/run.ts")}`;
  pkg.scripts.typecheck = "node -e 0";
  pkg.scripts["lint:new"] = "node -e 0";
  write(f.dir, "package.json", JSON.stringify(pkg));
  write(f.dir, "docs/features/demo/spec.md", spec);
  write(f.dir, "src/b.ts", 'export const label = "Save";\n');
  write(f.dir, "e2e/old.spec.ts", old);
  for (const [agent, model] of [["pipeline-diagnoser", "sonnet"]]) write(f.dir, `.claude/agents/${agent}.md`, `---\nname: ${agent}\ndescription: stub\nmodel: ${model}\n---\n\nbody\n`);
  git(f.dir, "add", "-A");
  git(f.dir, "commit", "-q", "-m", "an older feature");
  write(path.dirname(f.stubDir), "bin/npx", NPX, 0o755);
  return f;
}

const TESTS = { station: "tests", write: { "e2e/demo.spec.ts": DEMO } };
const CODE = { station: "implement", write: { "src/a.ts": "export const thing = 1;\n", "src/b.ts": 'export const label = "Keep";\n' } };
const step = (f: Fixture, rules: Record<string, unknown>[], env: Record<string, string> = {}): ReturnType<typeof factory> => factory(f, ["step", "demo", "1", "--no-push"], { ...plan(...rules), ...env });
const read = (f: Fixture, file: string): string => fs.readFileSync(path.join(f.dir, file), "utf8");
const inCommit = (f: Fixture): string[] => git(f.dir, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean);
/** Step 1 built up to a failing gate (the old test says Save, the code says Keep), and a decision made. */
function failedGate(): Fixture {
  const f = repo();
  const r = step(f, [TESTS, CODE]);
  expect(r.machine, r.text).toMatch(/^FACTORY: step FAIL mech-fail/);
  expect(stopFile(f)).toContain("E2E-90: the button says Save");
  expect(factory(f, ["decide", "demo", "--why", "D4 says Keep"]).status).toBe(0);
  return f;
}
const author = (f: Fixture, files: Record<string, string>, ...more: string[]): ReturnType<typeof factory> => send(f, "test-update", 1, { write: files, report: { summary: "WHY-CHANGED-17" } }, more);
const D4 = ["--decision", "D4"];

test("E2E-180: an old test a Decision contradicts is changed by the test author the orchestrator sends; the code stays, and the risk review sees what was changed and why", () => {
  const f = failedGate();
  const sent = author(f, { "e2e/old.spec.ts": NEW_KEEP + OLD_OTHER }, ...D4);
  expect(sent.status, sent.text).toBe(0);
  const r = step(f, []);
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "implement", "test-update", "risk-review"]);
  expect(read(f, "e2e/old.spec.ts")).toBe(NEW_KEEP + OLD_OTHER);
  expect(inCommit(f)).toEqual(expect.arrayContaining(["e2e/old.spec.ts", "src/a.ts", "src/b.ts", "e2e/demo.spec.ts"]));
  const index = read(f, ".run-logs/demo/briefs/risk-review-1-input.md");
  expect(index).toContain('replace e2e/old.spec.ts "E2E-90: the button says Save": the change cites D4. The test author: WHY-CHANGED-17');
  expect(index).toContain('add e2e/old.spec.ts "E2E-90: the button says Keep"');
  expect(index).not.toContain("E2E-91");
  expectValidEvents(f);
});

test("E2E-182: an old test never changes what it checks without a Decision of the spec: it is put back, and that is a failure of its own", () => {
  for (const text of [NEW_KEEP + OLD_OTHER, OLD_OTHER, OLD.replace('"Save"); })', '"Sa"); })')]) {
    const f = failedGate();
    const r = author(f, { "e2e/old.spec.ts": text });
    expect(r.machine, r.text).toMatch(/^FACTORY: send FAIL test-update-failed/);
    expect(stopFile(f)).toContain('"E2E-90: the button says Save" was there before this work');
    expect(stopFile(f)).toContain("decision 2 of 3 for step 1");
    expect(read(f, "e2e/old.spec.ts")).toBe(OLD);
  }
  const g = failedGate();
  expect(author(g, {}, "--decision", "D9").machine).toBe("FACTORY: send REFUSED decision-not-in-the-spec");
  expect(stations(g)).toEqual(["tests", "implement"]);
});

test("E2E-183: no test is skipped, run alone or left without an assertion, and the test author changes nothing but tests", () => {
  const cases: [Record<string, string>, string][] = [
    [{ "e2e/old.spec.ts": OLD.replace('test("E2E-90', 'test.skip("E2E-90') }, "skipped or run alone"],
    [{ "e2e/old.spec.ts": `test("E2E-90: the button says Keep", () => {});\n${OLD_OTHER}` }, "asserts nothing"],
    [{ "e2e/demo.spec.ts": 'test("E2E-01: a thing is there", () => {});\n' }, "asserts nothing any more"],
    [{ "src/c.ts": "export const c = 1;\n" }, "src/c.ts was changed"],
  ];
  for (const [files, why] of cases) {
    const f = failedGate();
    const r = author(f, files, ...D4);
    expect(r.machine, r.text).toMatch(/^FACTORY: send FAIL test-update-failed/);
    expect(stopFile(f)).toContain(why);
    expect(read(f, "e2e/old.spec.ts")).toBe(OLD);
    expect(read(f, "e2e/demo.spec.ts")).toBe(DEMO);
  }
});

test("E2E-184: a review that rejects the change goes to the orchestrator; a test author who puts the old test back leaves no trace of it, and the code is fixed instead", () => {
  const f = failedGate();
  expect(author(f, { "e2e/old.spec.ts": NEW_KEEP + OLD_OTHER }, ...D4).status).toBe(0);
  const reject = { station: "risk-review", status: "FAIL", report: { findings: [{ class: "conformance", severity: "blocking", file: "e2e/old.spec.ts", line: 1, summary: "D4 is about another button" }] } };
  expect(step(f, [reject]).machine).toBe("FACTORY: step FAIL risk-review-failed");
  expect(stopFile(f)).toContain("D4 is about another button");
  expect(factory(f, ["decide", "demo", "--why", "the reviewer is right"]).status).toBe(0);
  // One decision, two workers: who goes first is the orchestrator's choice.
  expect(author(f, { "e2e/old.spec.ts": OLD }).status).toBe(0);
  expect(send(f, "fix", 1, { write: { "src/b.ts": 'export const label = "Save";\n' } }).status).toBe(0);
  const r = step(f, []);
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "implement", "test-update", "risk-review", "test-update", "fix"]); // nothing left to review
  expect(inCommit(f)).not.toContain("e2e/old.spec.ts");
});

test("E2E-185: the Step's own locked test can be corrected after the code, without a Decision, and only past the risk review; a flaky one is just run again", () => {
  const f = failedGate();
  const own = t("E2E-01: a thing is there", "src/a.ts", "const thing");
  expect(author(f, { "e2e/demo.spec.ts": own }).status).toBe(0);
  expect(send(f, "fix", 1, { write: { "src/b.ts": 'export const label = "Save";\n' } }).status).toBe(0);
  const r = step(f, []);
  expect(r.status, r.text).toBe(0);
  expect(stations(f).at(-1)).toBe("risk-review");
  expect(read(f, ".run-logs/demo/briefs/risk-review-1-input.md")).toContain("one of the Step's own tests, no Decision cited");
  const g = repo();
  const flaky = step(g, [TESTS, { ...CODE, write: { ...CODE.write, "src/b.ts": 'export const label = "Save"; // again\n' } }], { FLAKE_ONCE: "e2e/old.spec.ts" });
  expect(flaky.status).toBe(1);
  expect(decided(g, ["step", "demo", "1", "--no-push"]).status).toBe(0);
  expect(stations(g)).toEqual(["tests", "implement"]);
});

test("E2E-186: the lock: an implementer that changes what a locked or an older test checks fails LOCKED", () => {
  for (const [file, text] of [["e2e/demo.spec.ts", DEMO.replace('"thing"', '"thi"')], ["e2e/old.spec.ts", NEW_KEEP + OLD_OTHER]]) {
    const f = repo(SPEC.replace("  - add `e2e/demo.spec.ts`", "  - add `e2e/demo.spec.ts`\n  - change `e2e/old.spec.ts`"));
    const r = step(f, [TESTS, { ...CODE, write: { ...CODE.write, [file]: text } }]);
    expect(r.status).toBe(1);
    expect(r.text).toContain(`FAIL LOCKED ${file} is a locked test and its titles or assertions changed`);
    expect(r.machine).toMatch(/^FACTORY: step FAIL mech-fail/);
    expect(stations(f)).toEqual(["tests", "implement"]);
    // A test author sent for something else does not lock the tampered test in.
    expect(factory(f, ["decide", "demo", "--why", "x"]).status).toBe(0);
    const other: Record<string, string> = file === "e2e/demo.spec.ts" ? { "e2e/old.spec.ts": OLD.replace("{ expect", "{ /* waits */ expect") } : { "e2e/demo.spec.ts": DEMO.replace("{ expect", "{ /* waits */ expect") };
    expect(author(f, other).status).toBe(0);
    expect(step(f, []).text).toContain(`FAIL LOCKED ${file}`);
  }
});

test("E2E-187: an older test the implementer says its code contradicts is run by the gate, though no Verify names it", () => {
  const f = repo(SPEC.replace("e2e/demo.spec.ts e2e/old.spec.ts --workers=1", "e2e/demo.spec.ts"));
  const conflict = { testConflicts: [{ file: "e2e/old.spec.ts", test: "E2E-90: the button says Save", why: "D4 says Keep" }] };
  const r = step(f, [TESTS, { ...CODE, status: "BLOCKED", report: conflict }]);
  expect(r.machine, r.text).toMatch(/^FACTORY: step FAIL mech-fail/);
  expect(stations(f)).toEqual(["tests", "implement"]);
  expect(stopFile(f)).toContain("The implementer said its code contradicts this test: e2e/old.spec.ts | E2E-90: the button says Save: D4 says Keep");
});

const RETIRES = SPEC.replace("  - add `e2e/demo.spec.ts`", "  - add `e2e/demo.spec.ts`\n  - change `e2e/old.spec.ts`").replace("- **Risk:** low", '- **Retires:**\n  - replace `e2e/old.spec.ts` "E2E-90: the button says Save" — D4\n- **Risk:** low');

test("E2E-188: an old test the Step retires is replaced before the code: red refuses its old title", () => {
  const f = repo(RETIRES);
  const tests = (attempt: number, old: string): Record<string, unknown> => ({ station: "tests", attempt, write: { "e2e/demo.spec.ts": DEMO, "e2e/old.spec.ts": old } });
  expect(step(f, [tests(1, OLD)]).machine).toMatch(/^FACTORY: step FAIL retired-test-unchanged/);
  write(f.dir, ".run-logs/demo/old-first-stop.md", stopFile(f));
  expect(factory(f, ["decide", "demo", "--why", "x"]).status).toBe(0);
  expect(send(f, "tests", 1, tests(2, NEW_KEEP + OLD_OTHER)).status).toBe(0);
  const r = step(f, [CODE]);
  expect(r.status, r.text).toBe(0);
  expect(read(f, ".run-logs/demo/old-first-stop.md")).toContain('STILL THERE: e2e/old.spec.ts "E2E-90: the button says Save"');
  expect(stations(f)).toEqual(["tests", "tests", "implement", "risk-review"]);
  expect(inCommit(f)).toContain("e2e/old.spec.ts");
});

test("E2E-189: the spec lint: a Retires line needs a real test, its file in Files and a Decision; an older spec the change can break must be named", () => {
  const page = { "src/app/things/page.tsx": 'import { label } from "../../b";\nexport default () => label;\n' };
  const lint = (spec: string): string => {
    const f = repo(spec, 'test("E2E-90: the button says Save", async ({ page }) => { await page.goto("/things/"); });\n');
    for (const [p, text] of Object.entries(page)) write(f.dir, p, text);
    git(f.dir, "add", "-A");
    git(f.dir, "commit", "-q", "-m", "page");
    return factory(f, ["affected", "--slug", "demo", "--check"]).text;
  };
  expect(lint(RETIRES)).toMatch(/^PASS RETIRES 1 older test/m);
  expect(lint(RETIRES)).toMatch(/^PASS AFFECTED 1 older spec/m);
  expect(lint(RETIRES.replace("— D4\n", "— D7\n"))).toMatch(/^FAIL RETIRES .*"D7", which is not a Decision/m);
  expect(lint(RETIRES.replace("says Save\" — D4", 'says Stop" — D4'))).toMatch(/^FAIL RETIRES .*does not declare/m);
  expect(lint(RETIRES.replace("  - change `e2e/old.spec.ts`\n", ""))).toMatch(/^FAIL RETIRES .*Files does not list/m);
  expect(lint(RETIRES.replace("  - replace `e2e", "  - swap `e2e"))).toMatch(/^FAIL RETIRES Step 1: want /m);
  expect(lint(SPEC.replace(" e2e/old.spec.ts --workers=1", ""))).toMatch(/^WARN AFFECTED 1 older spec\(s\) .*e2e\/old\.spec\.ts/m);
});

test("E2E-190: affected follows a spec's addresses to the pages, layouts, routes and helpers they reach, and names what no spec leads to", () => {
  const f = repo();
  const files: Record<string, string> = {
    "src/app/layout.tsx": 'import "./globals.css";\n',
    "src/app/globals.css": "a{}\n",
    "src/app/(shop)/things/[id]/page.tsx": 'import { price } from "@/lib/price";\n',
    "src/app/(shop)/layout.tsx": 'import "../../lib/nav";\n',
    "src/app/api/orders/route.ts": 'import { db } from "../../../lib/db.js";\n',
    "src/app/about/page.tsx": 'const x = import("../../lib/late");\n',
    "src/lib/price.ts": 'export * from "./round";\n',
    "src/lib/round.ts": "export const r = 1;\n",
    "src/lib/nav.ts": "export {};\n",
    "src/lib/db.ts": "export const db = 1;\n",
    "src/lib/late.ts": "export {};\n",
    "src/lib/unused.ts": "export {};\n",
    "e2e/support/go.ts": 'export const go = (p) => p.goto("/about?x=1");\n',
    "e2e/things.spec.ts": 'await page.goto(`/things/${id}/#top`);\n',
    "e2e/orders.spec.ts": 'await request.post("http://localhost:3000/api/orders");\n',
    "e2e/about.spec.ts": 'import { go } from "./support/go";\n',
  };
  for (const [p, text] of Object.entries(files)) write(f.dir, p, text);
  const cwd = process.cwd();
  process.chdir(f.dir);
  try {
    const specs = (...changed: string[]): string[] => affectedBy(changed).affected.map((a) => a.spec);
    expect(specs("src/lib/round.ts")).toEqual(["e2e/things.spec.ts"]);
    expect(specs("src/lib/nav.ts")).toEqual(["e2e/things.spec.ts"]); // the group's layout
    expect(specs("src/lib/db.ts")).toEqual(["e2e/orders.spec.ts"]);
    expect(specs("src/lib/late.ts")).toEqual(["e2e/about.spec.ts"]); // an address in a helper, a dynamic import
    expect(specs("e2e/support/go.ts")).toEqual(["e2e/about.spec.ts"]);
    expect(specs("src/app/globals.css")).toEqual(["e2e/about.spec.ts", "e2e/orders.spec.ts", "e2e/things.spec.ts"]);
    expect(affectedBy(["src/lib/unused.ts"])).toEqual({ affected: [], unmapped: ["src/lib/unused.ts"] });
    expect(affectedBy(["src/lib/round.ts"]).affected[0].via).toEqual(["src/app/(shop)/things/[id]/page.tsx", "src/lib/price.ts", "src/lib/round.ts"]);
  } finally {
    process.chdir(cwd);
  }
});


/** The slice is built: Step 1 is committed with its trailer, and src/b.ts says Keep. An older spec reads src/b.ts and is not in any Verify. */
function builtSlice(old = OLD): Fixture {
  const f = repo(SPEC.replace(" e2e/old.spec.ts --workers=1", ""), `// reads "src/b.ts"\n${old}`);
  write(f.dir, "src/a.ts", "export const thing = 1;\n");
  write(f.dir, "src/b.ts", 'export const label = "Keep";\n');
  write(f.dir, "e2e/demo.spec.ts", DEMO);
  git(f.dir, "add", "src", "e2e");
  git(f.dir, "commit", "-q", "-m", "feat(demo): step 1 — the button says Keep", "-m", "Factory-Run: r\nFactory-Stage: implement\nFactory-Step: demo/1");
  return f;
}
const complete = (f: Fixture, rules: Record<string, unknown>[]): ReturnType<typeof factory> => factory(f, ["complete", "demo", "--verify", "--no-push"], plan(...rules));
const completions = (f: Fixture): unknown[] => events(f).filter((e) => e.type === "completion").map((e) => e.outcome);

test("E2E-192: complete runs the older specs the slice can break; one a Decision contradicts is replaced in a completion fix without touching the code", () => {
  const f = builtSlice();
  const comment = '// reads "src/b.ts"\n';
  expect(complete(f, []).machine).toBe("FACTORY: complete FAIL completion-e2e-failed");
  expect(stations(f)).toEqual([]);
  expect(stopFile(f)).toContain('Failing: e2e/old.spec.ts "E2E-90: the button says Save"');
  expect(stopFile(f)).toContain("the commit before the slice is ");
  expect(factory(f, ["decide", "demo", "--why", "D4"]).status).toBe(0);
  expect(author(f, { "e2e/old.spec.ts": comment + NEW_KEEP + OLD_OTHER }, ...D4).status).toBe(0);
  const r = complete(f, []);
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["test-update", "risk-review", "feature-review"]);
  expect(subjects(f)[0]).toBe("fix(demo): step 1 completion fix");
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD")).toContain("e2e/old.spec.ts");
  expect(completions(f)).toEqual(["e2e-pass", "review-pass"]);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/before"))).toBe(false);
  expect(git(f.dir, "worktree", "list").trim().split("\n")).toHaveLength(1);
});

test("E2E-193: an older test that failed before the slice too is reported and stops nothing", () => {
  const broken = t("E2E-92: never true", "src/b.ts", "NOWHERE");
  const f = builtSlice(OLD_OTHER + broken);
  const r = complete(f, []);
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["feature-review"]);
  expect(completions(f)).toEqual(["older-failed-before:1", "e2e-pass", "review-pass"]);
  expect(read(f, ".run-logs/demo/briefs/completion.txt")).toContain('FAILED BEFORE THIS SLICE TOO (not its doing): e2e/old.spec.ts "E2E-92: never true"');
});
