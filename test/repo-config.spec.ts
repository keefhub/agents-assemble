// Node only: what makes agents-assemble shareable. A repository's .claude/agents-assemble.json sets its branches, the
// gate sources the repository's own checks, and the `aa` launcher runs the package's commands in the repository.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { ROOT, SPEC, factory, git, makeRepo, write } from "./support/factory-fixtures";

const AA = path.join(ROOT, "bin", "aa.mjs");

function aa(dir: string, args: string[], env: Record<string, string> = {}): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [AA, ...args], { cwd: dir, encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

/** A repository with the fixture spec committed and Step 1's change (src/a.ts) written, ready for the gate. */
function gateRepo(): string {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "aa-config-")), "repo");
  fs.mkdirSync(dir);
  git(dir, "init", "-q", "-b", "work");
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  write(dir, "docs/features/demo/spec.md", SPEC);
  write(dir, "README.md", "fixture\n");
  git(dir, "add", "docs", "README.md");
  git(dir, "commit", "-q", "-m", "spec");
  return dir;
}

function hook(command: string, projectDir: string, env: Record<string, string> = {}): { status: number | null; stderr: string } {
  const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
  const r = spawnSync("bash", [path.join(ROOT, "hooks", "guard-bash.sh")], { input: payload, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, ...env } });
  return { status: r.status, stderr: r.stderr };
}

test("CFG-01: aa root prints the package directory, and an unknown command prints the usage", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aa-root-"));
  expect(aa(dir, ["root"]).out.trim()).toBe(ROOT);
  const bad = aa(dir, ["nonsense"]);
  expect(bad.status).toBe(2);
  expect(bad.out).toMatch(/^usage: aa </);
});

test("CFG-02: the gate sources the repository's own checks, whose fail makes MECH: FAIL; without the file it says so and passes", () => {
  const dir = gateRepo();
  const run = () => {
    const r = spawnSync("bash", [path.join(ROOT, "src", "sh", "check-task.sh"), "demo", "1"], { cwd: dir, encoding: "utf8", env: { ...process.env, CHECK_SKIP_RUN: "1" } });
    return (r.stdout ?? "") + (r.stderr ?? "");
  };
  const stepFiles = SPEC.match(/`(src\/[^`]+)`/g)?.map((m) => m.slice(1, -1)) ?? [];
  for (const f of stepFiles) write(dir, f, "export const a = 1;\n");
  const without = run();
  expect(without).toMatch(/^SKIP LOCAL no \.claude\/check-task\.local\.sh/m);
  expect(without).not.toMatch(/^FAIL HOUSE/m);

  write(dir, ".claude/check-task.local.sh", 'fail HOUSE "house rule broken"\nhigh_paths+=("src/a.ts")\n');
  git(dir, "add", ".claude/check-task.local.sh");
  git(dir, "commit", "-q", "-m", "house rules");
  const withLocal = run();
  expect(withLocal).toMatch(/^FAIL HOUSE house rule broken$/m);
  expect(withLocal).toMatch(/^MECH: FAIL$/m);
  expect(withLocal).toMatch(/^TIER-REASONS .*note: diff touches .*src\/a\.ts/m);
});

test("CFG-03: the gate's localChecks path comes from AA_LOCAL_CHECKS, which aa sets from .claude/agents-assemble.json", () => {
  const dir = gateRepo();
  write(dir, "rules/gate.sh", 'pass HOUSE "custom path sourced"\n');
  write(dir, ".claude/agents-assemble.json", JSON.stringify({ localChecks: "rules/gate.sh" }));
  git(dir, "add", "rules", ".claude");
  git(dir, "commit", "-q", "-m", "config");
  const r = aa(dir, ["check-task", "demo", "1"], { CHECK_SKIP_RUN: "1" });
  expect(r.out).toMatch(/^PASS HOUSE custom path sourced$/m);
});

test("CFG-04: protectedBranches in .claude/agents-assemble.json refuses a run on that branch", () => {
  const f = makeRepo("trunk");
  const before = factory(f, ["check-tree", "demo"]);
  expect(before.machine).not.toMatch(/protected-branch/);
  write(f.dir, ".claude/agents-assemble.json", JSON.stringify({ protectedBranches: ["trunk"] }));
  const after = factory(f, ["commit", "demo", "1"]);
  expect(after.status).toBe(2);
  expect(after.machine).toMatch(/REFUSED protected-branch-trunk/);
});

test("CFG-05: the guard hook takes the base and protected branches from .claude/agents-assemble.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aa-guard-"));
  // Defaults: develop is the base and protected.
  expect(hook("gh pr create --base main --title t --body b", dir).status).toBe(2);
  expect(hook("gh pr create --base develop --title t --body b", dir).status).toBe(0);
  expect(hook("git push origin develop", dir).status).toBe(2);
  write(dir, ".claude/agents-assemble.json", JSON.stringify({ baseBranch: "main", protectedBranches: ["main", "release"] }));
  expect(hook("gh pr create --base main --title t --body b", dir).status).toBe(0);
  expect(hook("gh pr create --base develop --title t --body b", dir).status).toBe(2);
  expect(hook("git push origin release", dir).status).toBe(2);
  expect(hook("git push origin develop", dir).status).toBe(0);
});

test("CFG-06: the plugin manifests name the plugin, the marketplace serves it from the repository root, and the hook runs the guard", () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8")) as { name: string };
  const market = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "marketplace.json"), "utf8")) as { name: string; plugins: { name: string; source: string }[] };
  expect(plugin.name).toBe("agents-assemble");
  expect(market.plugins).toEqual([expect.objectContaining({ name: "agents-assemble", source: "./" })]);
  const hooks = fs.readFileSync(path.join(ROOT, "hooks", "hooks.json"), "utf8");
  expect(hooks).toContain('${CLAUDE_PLUGIN_ROOT}/hooks/guard-bash.sh');
  for (const dir of ["skills", "agents"]) expect(fs.readdirSync(path.join(ROOT, dir)).length).toBeGreaterThan(10);
});

test("CFG-07: no skill, agent or shipped doc points at the old in-repository paths of the workflow", () => {
  const offenders: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(md|ts|sh|json)$/.test(e.name) && /(?<![\w/-])(scripts\/(factory|check-task|check-spec|step-packet|guard-bash|verify)|\.claude\/skills\/)/.test(fs.readFileSync(p, "utf8"))) offenders.push(path.relative(ROOT, p));
    }
  };
  for (const d of ["skills", "agents", "src", "hooks", "templates"]) walk(path.join(ROOT, d));
  expect(offenders).toEqual([]);
});
