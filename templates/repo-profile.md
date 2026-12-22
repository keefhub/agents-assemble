# Repo profile — <repository name>

The agents-assemble skills and agents cite this file for every fact about this repository. The rules every repository
shares are in `node_modules/agents-assemble/docs/workflow-profile.md`; the sections that say "shared" point there.
Fix a fact here when it changes.

## Branches

- Base branch: `develop` (`baseBranch` in `.claude/agents-assemble.json`) — the base pull requests target and that
  `/thermos` and the thermo-nuclear reviews diff against.
- Protected branches: `develop`, `main`, `master` (`protectedBranches`). No agent commits, pushes or writes to them; work
  on a feature branch and open a pull request (the agents-assemble guard hook enforces it).
- The pull request description follows `.github/pull_request_template.md` (if the repository has one).
- Where `gh pr` is refused (a Claude cloud session), use `gh api` REST: `repos/{owner}/{repo}/pulls`.
- Commit style: Conventional Commits — `feat(<slug>): …`, `fix(<scope>): …`, `docs(<slug>): …`.

## Models

Shared: `node_modules/agents-assemble/docs/workflow-profile.md` § Models.

## Verification commands

The conveyor and the gate call these npm scripts by name; `package.json` must define each one.

| Command | Applies | Success signal |
| --- | --- | --- |
| `npm run typecheck` | Every task | Exits 0 |
| `npm run lint:new` | Every task: the repository's lint gate (plain `eslint .` when there is no known baseline error) | Exits 0 |
| `npm run build` | Every task, and before a feature is marked complete | Exits 0 |
| `npx playwright test e2e/<slug>.spec.ts -g "<E2E-id regex>"` | One browser row, after a current build | The matching row passes |
| `npx playwright test e2e/<slug>.spec.ts` | The only whole-spec e2e run the pipeline requires: at feature completion and before pushing | Every test in the file passes |
| `npm run step:packet -- <slug> <step>` | Every task, first (`aa step-packet`) | Last line `PACKET: <path> …` |
| `npm run check:task -- <slug> <step> [--escalate <reasons>]` | Every task, the mechanical gate (`aa check-task`, plus `.claude/check-task.local.sh`) | Last three lines `MECH: PASS`, `TIER: high\|low`, `ESCALATE: …` |
| `npm run -s verify -- <command>` | Every test, build, lint or type run (`aa verify`): the whole output in a log, a digest on screen | The command's own exit status |
| `npm run check:spec -- <slug>` | Once per spec (`aa check-spec`) | Last line `SPEC-LINT: PASS` |

## Environment

Steps the factory orchestrator runs before a build, beyond `npm ci` and Playwright's Chromium (for example
`npx next typegen` when `.next/types` is missing). None: write "None".

## Behavioral gate

Shared conventions: `node_modules/agents-assemble/docs/workflow-profile.md` § Behavioral gate. This repository:

- How the app is served for the tests (e.g. `next start` on `http://localhost:3100`), and what `playwright.config.ts`
  generates per run.
- What is stood in for (external services, databases, sign-in) and how.
- The baseline spec, if any.

## Feature docs

Shared: `node_modules/agents-assemble/docs/workflow-profile.md` § Feature docs. This repository:

- **Design system:** where the tokens live and which document describes them.
- **Domain entry point:** where discovery starts when a story names no `domain:`.

## Layers

Used for a task's `[Layer]` tag (a label and context; the tier comes from § Gate risk tiers). What each layer may do
is in `node_modules/agents-assemble/docs/code-structure.md`; change the rows if this repository does not follow it.

| Layer | Covers |
| --- | --- |
| `page` | `src/app/**/page.tsx`, `layout.tsx` |
| `controller` | `src/app/**/route.ts`, `actions.ts` |
| `business` | `src/modules/**/*.service.ts` |
| `data-access` | `src/modules/**/*.repository.ts`, migrations |
| `ui` | `src/features/**`, `src/components/**` |
| `lib` | `src/lib/**` |
| `e2e` | `e2e/**`, `playwright.config.ts` |
| `tooling` | `scripts/**`, `.claude/**` |

## Model roles and escalation

Shared: `node_modules/agents-assemble/docs/workflow-profile.md` § Model roles and escalation.

## Phases

Shared: `node_modules/agents-assemble/docs/workflow-profile.md` § Phases.

## Known-dirty paths

Files a tool rewrites on its own; `knownDirty` in `.claude/agents-assemble.json` lists them for the gate, and nothing may
stage them. None: write "None".

## Gate risk tiers

Shared: `node_modules/agents-assemble/docs/workflow-profile.md` § Gate risk tiers. This repository:

- **High-risk paths** (`/spec-this` marks a Step touching one `Risk: high`): …
- **Usual low-tier kinds:** presentation-only component changes, token and style changes, docs, spec-only test changes.
- **Sensitive paths** named on the gate's `TIER-REASONS` line: added to `high_paths` in `.claude/check-task.local.sh`.

## Bugfix

Optional, read by `/bugfix`: typical problem areas, the high-risk paths that need approval before a fix, and how to
reproduce at the right layer.
