#!/usr/bin/env node
// agents-assemble launcher. A consuming repository maps its npm scripts onto it:
//   "factory": "aa factory", "check:task": "aa check-task", "check:spec": "aa check-spec",
//   "step:packet": "aa step-packet", "verify": "aa verify"
// The workflow's skills and the conveyor call those npm scripts by name, so the names are the contract.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const tsx = require.resolve("tsx/cli");

const commands = {
  factory: ["tsx", "src/factory/cli.ts"],
  verify: ["tsx", "src/verify/run.ts"],
  "check-task": ["bash", "src/sh/check-task.sh"],
  "check-spec": ["bash", "src/sh/check-spec.sh"],
  "step-packet": ["bash", "src/sh/step-packet.sh"],
  "check-structure": ["node", "src/structure/check.mjs"],
  guard: ["bash", "hooks/guard-bash.sh"],
  init: ["node", "blueprints/init.mjs"],
  cicd: ["node", "blueprints/ci-cd/init.mjs"],
  "github-setup": ["node", "blueprints/ci-cd/github-setup.mjs"],
};

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "root") {
  process.stdout.write(pkg + "\n");
  process.exit(0);
}
if (!cmd || !(cmd in commands)) {
  process.stderr.write(`usage: aa <${Object.keys(commands).join("|")}|root> [args...]\n`);
  process.exit(2);
}

// The repository's settings, as AA_* variables for the shell scripts (the TypeScript reads the file itself).
const defaults = {
  baseBranch: "develop",
  protectedBranches: ["develop", "main", "master"],
  screensDir: "src/app/",
  docFiles: ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"],
  localChecks: ".claude/check-task.local.sh",
  knownDirty: [],
  codeStructure: false,
};
let config = defaults;
const file = path.join(process.cwd(), ".claude", "agents-assemble.json");
if (fs.existsSync(file)) {
  try {
    config = { ...defaults, ...JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    process.stderr.write(`aa: .claude/agents-assemble.json is not valid JSON: ${e.message}\n`);
    process.exit(2);
  }
}
const env = {
  ...process.env,
  AA_ROOT: pkg,
  AA_BASE_BRANCH: config.baseBranch,
  AA_PROTECTED_BRANCHES: config.protectedBranches.join(" "),
  AA_SCREENS_DIR: config.screensDir,
  AA_DOC_FILES: config.docFiles.join(" "),
  AA_LOCAL_CHECKS: config.localChecks,
  AA_KNOWN_DIRTY: config.knownDirty.join(" "),
  AA_CODE_STRUCTURE: config.codeStructure ? "1" : "",
};

const [runner, script] = commands[cmd];
const argv = runner === "node" ? [process.execPath, [path.join(pkg, script), ...rest]] : runner === "tsx" ? [process.execPath, [tsx, path.join(pkg, script), ...rest]] : ["bash", [path.join(pkg, script), ...rest]];
const r = spawnSync(argv[0], argv[1], { stdio: "inherit", env });
process.exit(r.status ?? 1);
