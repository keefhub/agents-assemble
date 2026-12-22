// The consuming repository's settings for the workflow, read once from `.claude/agents-assemble.json` at the repository
// root (the current directory, which every conveyor command runs from). Every field is optional; the defaults below are
// the conventions the workflow was built with. The `aa` launcher passes the same values to the shell scripts as
// AA_* environment variables, so the TypeScript and the shell read one file.

import fs from "node:fs";
import path from "node:path";

export type RepoConfig = {
  /** The branch pull requests target and reviews diff against. */
  baseBranch: string;
  /** Branches no agent commits or pushes to. */
  protectedBranches: string[];
  /** Directory prefix of the app's existing screens: a spec revision that newly brings one into a Step is flagged. */
  screensDir: string;
  /** Docs the orchestrator edits: a change to one is warned about, never failed, by the gate. */
  docFiles: string[];
  /** Repo-specific static checks, sourced by the mechanical gate after its generic checks (bash). */
  localChecks: string;
  /** Paths a tool rewrites on its own (e.g. AGENTS.md under `next dev`): ignored by the gate unless staged. */
  knownDirty: string[];
  /** The gate holds new code to docs/code-structure.md. Off unless the repository turns it on. */
  codeStructure: boolean;
};

export const CONFIG_FILE = ".claude/agents-assemble.json";

export const DEFAULTS: RepoConfig = {
  baseBranch: "develop",
  protectedBranches: ["develop", "main", "master"],
  screensDir: "src/app/",
  docFiles: ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"],
  localChecks: ".claude/check-task.local.sh",
  knownDirty: [],
  codeStructure: false,
};

let cached: { root: string; config: RepoConfig } | undefined;

export function loadConfig(root: string = process.cwd()): RepoConfig {
  if (cached && cached.root === root) return cached.config;
  const file = path.join(root, CONFIG_FILE);
  let raw: Partial<RepoConfig> = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<RepoConfig>;
    } catch (e) {
      throw new Error(`${CONFIG_FILE} is not valid JSON: ${(e as Error).message}`);
    }
  }
  const config: RepoConfig = { ...DEFAULTS, ...raw };
  cached = { root, config };
  return config;
}

/** The AA_* environment the shell scripts read. */
export function configEnv(config: RepoConfig = loadConfig()): Record<string, string> {
  return {
    AA_BASE_BRANCH: config.baseBranch,
    AA_PROTECTED_BRANCHES: config.protectedBranches.join(" "),
    AA_SCREENS_DIR: config.screensDir,
    AA_DOC_FILES: config.docFiles.join(" "),
    AA_LOCAL_CHECKS: config.localChecks,
    AA_KNOWN_DIRTY: config.knownDirty.join(" "),
    AA_CODE_STRUCTURE: config.codeStructure ? "1" : "",
  };
}
