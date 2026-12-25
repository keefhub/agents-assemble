// Node only: `aa init` brings a repository up to standard, and never replaces what is already there.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { ROOT, git, write } from "./support/factory-fixtures";

const run = (cwd: string, file: string, args: string[]): { status: number | null; out: string } => {
  const r = spawnSync(process.execPath, [path.join(ROOT, file), ...args], { cwd, encoding: "utf8", timeout: 110_000 });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
const init = (dir: string, ...args: string[]) => run(dir, "bin/aa.mjs", ["init", "--no-install", ...args]);
const read = (dir: string, f: string): string => fs.readFileSync(path.join(dir, f), "utf8");
const PKG = JSON.stringify({ name: "shop", scripts: { lint: "eslint .", build: "next build" }, dependencies: { next: "1" } });

function repo(files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aa-init-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  for (const [f, body] of Object.entries({ "package.json": PKG, "package-lock.json": "{}", "tsconfig.json": "{}", ...files })) write(dir, f, body);
  return dir;
}
const snapshot = (dir: string): string => JSON.stringify((fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => !f.startsWith(".git/") && fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => [f, read(dir, f)]));

test("INIT-01: a new project gets the pipeline and the CI/CD, and a second run changes nothing", () => {
  const dir = repo({ "AGENTS.md": "rules\n" });
  const before = snapshot(dir);
  const plan = init(dir, "--staging", "sit", "--dry-run");
  expect(plan.status, plan.out).toBe(0);
  expect(snapshot(dir)).toBe(before);
  expect(init(dir, "--staging", "sit").status).toBe(0);
  for (const f of [".claude/repo-profile.md", "docs/features/OVERVIEW.md", "docs/factory/extension-points.md", "playwright.config.ts", ".github/workflows/cicd.yml"]) expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
  expect(JSON.parse(read(dir, ".claude/agents-assemble.json"))).toMatchObject({ baseBranch: "sit", codeStructure: true, protectedBranches: ["sit", "main", "master"] });
  expect(JSON.parse(read(dir, ".claude/settings.json")).enabledPlugins).toEqual({ "agents-assemble@agents-assemble": true });
  expect(JSON.parse(read(dir, "package.json")).scripts).toMatchObject({ factory: "aa factory", typecheck: "tsc --noEmit", "lint:new": "npm run lint", build: "next build" });
  expect(JSON.parse(read(dir, ".github/cicd/config.json")).checks).toEqual(["npm run typecheck", "npm run lint:new", "npm run build"]);
  expect(read(dir, "CLAUDE.md")).toMatch(/^# shop\n\n@AGENTS\.md\n[\s\S]*## Domain facts[\s\S]*## Never violate[\s\S]*# AI Agent Implementation Workflow/);
  const after = snapshot(dir);
  const again = init(dir);
  expect(again.status, again.out).toBe(0);
  expect(snapshot(dir)).toBe(after);
});

test("INIT-02: what an existing repository has stays", () => {
  const dir = repo({
    "CLAUDE.md": "# Mine\n\n## Layout\n\nMy layout.\n",
    ".claude/settings.json": JSON.stringify({ model: "sonnet", permissions: { allow: ["x"] }, enabledPlugins: { other: true } }),
    ".claude/repo-profile.md": "my profile\n",
    ".gitignore": "/node_modules\n/test-results/",
    "package.json": JSON.stringify({ name: "shop", scripts: { lint: "biome", "lint:new": "mine", verify: "my verify", build: "b" } }),
  });
  const r = init(dir, "--production", "main");
  expect(r.status, r.out).toBe(0);
  expect(r.out).toContain('The script "verify" is "my verify"');
  expect(read(dir, "CLAUDE.md").startsWith("# Mine\n\n## Layout\n\nMy layout.\n")).toBe(true);
  expect(read(dir, "CLAUDE.md").match(/^## Layout/gm)).toHaveLength(1);
  expect(JSON.parse(read(dir, ".claude/settings.json"))).toMatchObject({ model: "sonnet", permissions: { allow: ["x"] }, enabledPlugins: { other: true, "agents-assemble@agents-assemble": true } });
  expect(read(dir, ".claude/repo-profile.md")).toBe("my profile\n");
  expect(read(dir, ".gitignore")).toBe("/node_modules\n/test-results/\n.run-logs/\nplaywright-report/\n");
  expect(JSON.parse(read(dir, "package.json")).scripts).toMatchObject({ "lint:new": "mine", verify: "my verify" });
});

test("INIT-03: a stop writes nothing", () => {
  const dir = repo({ ".github/workflows/cicd.yml": "name: mine\n" });
  const before = snapshot(dir);
  const r = init(dir, "--production", "main");
  expect(r.status).toBe(1);
  expect(r.out).toContain("was not made by this blueprint");
  expect(snapshot(dir)).toBe(before);
  const broken = repo({ ".claude/settings.json": "{ // comment\n}" });
  expect(init(broken, "--production", "main").out).toContain("not plain JSON");
  expect(fs.existsSync(path.join(broken, ".github"))).toBe(false);
});

test("INIT-04: --no-cicd leaves GitHub alone", () => {
  const dir = repo();
  expect(init(dir, "--no-cicd").status).toBe(0);
  expect(fs.existsSync(path.join(dir, ".github"))).toBe(false);
  expect(fs.existsSync(path.join(dir, "CLAUDE.md"))).toBe(true);
});

test("INIT-05: the CI/CD blueprint passes its own self-test", () => {
  const r = run(ROOT, "blueprints/ci-cd/selftest.mjs", []);
  expect(r.status, r.out).toBe(0);
});

test("INIT-06: the live branch is found, and asked for when it is unclear", () => {
  const dir = repo();
  git(dir, "remote", "add", "origin", "git@github.com:o/shop.git");
  git(dir, "commit", "-q", "--allow-empty", "-m", "x");
  git(dir, "branch", "master");
  const unclear = init(dir);
  expect(unclear.status).toBe(1);
  expect(unclear.out).toContain("pass --production <branch>");
  git(dir, "branch", "-D", "master");
  git(dir, "checkout", "-q", "-b", "setup");
  const r = init(dir);
  expect(r.status, r.out).toBe(0);
  expect(JSON.parse(read(dir, ".github/cicd/config.json"))).toMatchObject({ production: "main", staging: "develop" });
  expect(r.out).toContain("github-setup --repo o/shop --apply");
});

test("INIT-07: it installs the packages, and says so when that fails", () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "aa-bin-"));
  const install = (exit: number) => {
    const dir = repo();
    fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh\necho "$@" > npm-args\nexit ${exit}\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, [path.join(ROOT, "bin/aa.mjs"), "init"], { cwd: dir, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    expect(read(dir, "npm-args")).toBe("install -D github:keefhub/agents-assemble @playwright/test\n");
    return r;
  };
  const good = install(0);
  expect(good.status, good.stderr).toBe(0);
  expect(good.stdout).not.toContain("Install the packages");
  const bad = install(1);
  expect(bad.status).toBe(1);
  expect(bad.stdout).toContain("Install the packages:  npm install -D");
});

test("INIT-08: a mistyped option writes nothing", () => {
  const dir = repo();
  const before = snapshot(dir);
  expect(init(dir, "--dryrun").status).toBe(1);
  expect(init(dir, "--no-cicd", "--dryrun").status).toBe(1);
  expect(snapshot(dir)).toBe(before);
});
