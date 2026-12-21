# agents-assemble

where virtual workers work tirelessly

A shared agentic feature pipeline for Claude Code. You describe a feature once. The pipeline writes the intent and the
stories, specifies each slice, builds it test-first on a conveyor of headless workers, reviews it, and opens one pull
request. Any repository can use it. Each repository keeps only its own facts.

It comes in two parts, both from this repository:

| Part | What it carries | How a repository gets it |
| --- | --- | --- |
| **Claude Code plugin** | 18 skills (`/ship-this`, `/agentic-*`, `/run-this`, `/spec-this`, `/do-this`, `/thermos`, `/bugfix`, …), 19 agents, and the Bash guard hook | `.claude/settings.json` (`extraKnownMarketplaces` + `enabledPlugins`) |
| **npm package** | The conveyor CLI (`aa factory`), the mechanical gate (`aa check-task`), the spec lint (`aa check-spec`), step packets (`aa step-packet`), the run digest (`aa verify`), and the docs the skills cite | `devDependencies` from GitHub |

## Use it in a repository

### Requirements

- Node 20+ with npm, git, and `gh` for pull requests.
- **Playwright** is the behavioural gate. Tests live in `e2e/<slug>.spec.ts`, with one test per `E2E-NN:` row.
  `playwright.config.ts` writes a JSON report to `process.env.VERIFY_PLAYWRIGHT_JSON` when it is set.
- npm scripts named `typecheck`, `lint:new` and `build`. The conveyor calls them by name. Use plain `eslint .` for
  `lint:new` if you have no known baseline error.

### 1. Install the plugin

In the repository's `.claude/settings.json` (see [templates/settings.json](templates/settings.json)):

```json
{
  "model": "opus",
  "extraKnownMarketplaces": {
    "agents-assemble": { "source": { "source": "github", "repo": "keefhub/agents-assemble" } }
  },
  "enabledPlugins": { "agents-assemble@agents-assemble": true }
}
```

Everyone who opens the repository, cloud sessions included, gets the skills, agents and guard hook. To try it by hand:

```
/plugin install agents-assemble --marketplace keefhub/agents-assemble
```

Plugin skills are namespaced. If another plugin has a skill of the same name, type `/agents-assemble:ship-this`.

### 2. Install the package

```bash
npm install -D github:keefhub/agents-assemble#<tag or commit>
```

Then map the scripts the skills call:

```json
"scripts": {
  "factory": "aa factory",
  "check:task": "aa check-task",
  "check:spec": "aa check-spec",
  "step:packet": "aa step-packet",
  "verify": "aa verify"
}
```

Pin a tag or commit, and pin the plugin to the same version. A newer package with older skills (or the reverse) can
disagree on the conveyor's commands.

### 3. Add the repository's own files

Copy these from [templates/](templates/) and fill them in:

| File | What it holds |
| --- | --- |
| `.claude/agents-assemble.json` | Base branch, protected branches, screens directory, doc files, local checks path, known-dirty paths. Every field is optional; the defaults are shown in the template. |
| `.claude/repo-profile.md` | The repository's facts: commands, behavioural gate, layers, high-risk paths. The shared rules are pointers to [docs/workflow-profile.md](docs/workflow-profile.md). |
| `.claude/check-task.local.sh` | The repository's own gate rules (bash, sourced by `check:task`), e.g. no raw colours or forbidden imports. Optional. |
| `CLAUDE.md` | Your stack, commands, `## Invariants` and `## Conventions`, then the workflow sections from [templates/CLAUDE.workflow.md](templates/CLAUDE.workflow.md). |
| `docs/features/OVERVIEW.md` | The product overview the pipeline re-reads before each feature. |
| `docs/factory/extension-points.md` | The app's extension points; the design stage adds to it. |
| `.gitignore` | Add `.run-logs/`. |

### 4. Run it

```
/ship-this "<a feature in plain words>"
```

`/ship-this` is the usual way in: a short interview, then everything hands-off until the pull request is open. The full
map of skills is in [templates/CLAUDE.workflow.md](templates/CLAUDE.workflow.md). The conveyor's commands are in
[docs/factory/conveyor.md](docs/factory/conveyor.md).

## What stays in each repository, and what comes from here

- **From here:** every skill, every agent, the guard hook, the conveyor, the gate's generic checks (manifest, locked
  tests, silenced checks, `E2E-` ids, dependencies, `.env` files, spec naming), the spec lint, and the factory's design
  docs.
- **In the repository:** its config, its profile, its own gate rules, its `CLAUDE.md`, and everything the pipeline
  writes there: `docs/features/`, `docs/requirements/`, `docs/factory/extension-points.md`, `docs/factory/reviews/`,
  `e2e/`, `.run-logs/`.
- **Overriding an agent:** a repository's own `.claude/agents/<name>.md` wins over the packaged one. The conveyor uses
  it, and it must still name the model the station table sets. The packaged agents are passed to `claude -p` inline
  (`--agents`), so headless workers run whether or not the plugin is enabled.

## Layout

```
.claude-plugin/   plugin.json and marketplace.json (this repository is its own marketplace)
skills/           the plugin's skills
agents/           the plugin's agents (also used by the conveyor)
hooks/            hooks.json and guard-bash.sh
bin/aa.mjs        the launcher behind the npm scripts; reads .claude/agents-assemble.json
src/factory/      the conveyor CLI
src/sh/           check-task.sh, check-spec.sh, step-packet.sh
src/verify/       the run digest
src/playwright/   needs-server.ts, a helper for a repository's playwright.config.ts
docs/             workflow-profile.md (shared profile rules) and factory/ (the factory's design and command docs)
templates/        what a repository copies in
examples/         my-portfolio's own config, gate rules and migration notes
test/             the conveyor's tests (Playwright, Node only, against throwaway repositories)
```

## Develop

```bash
npm install
npm run typecheck
npm test            # 228 tests; Node only, about 3 minutes
```

`AA_PARITY_REPO=<path to a repository that uses agents-assemble> npx playwright test test/factory-conveyor.spec.ts -g E2E-30`
checks that the gate and the conveyor read every real spec of that repository the same way.
