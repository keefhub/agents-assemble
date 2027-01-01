# Workflow profile — the rules every repository shares

The repository's own `.claude/repo-profile.md` holds its facts (branches, commands, layers, sensitive paths) and points
here for the sections below, which are the same in every repository that uses agents-assemble. Change them here, in one
place.

## Models

Three tiers, fixed by role. Never raise or lower a role's tier; retry or re-scope the work instead.

| Role | Model | Set by |
| --- | --- | --- |
| Orchestrators (the chat session and `factory-orchestrator`) | **Opus** | `"model": "opus"` in the repository's `.claude/settings.json`; a session started on another model switches to Opus before orchestrating |
| Designer (`pipeline-designer`: one design per goal, the design stage) | **Opus** | `model: opus` in its definition and `tier: "opus"` in agents-assemble `src/factory/stations.ts`; the one worker not on Sonnet (owner's ruling, 2026-12-13) |
| Implementer and every other worker that writes or reviews (spec writer, test author, implementer, every reviewer) | **Sonnet** | `model: sonnet` in each definition in agents-assemble `agents/` (a repository may override one with its own `.claude/agents/<name>.md`), and `model: "sonnet"` on every dispatch |
| File and code search | **Haiku** | the `code-search` agent (agents-assemble `agents/code-search.md`, `model: haiku`), dispatched with `model: "haiku"` |

- **Orchestrator: Opus.** The chat session that runs the stage skills holds the plan, runs the
  scripts, makes the gate decisions and writes the commits. `"model": "opus"` in the repository's `.claude/settings.json` sets it.
- **`factory-orchestrator`: Opus.** The agent `/do-this` dispatches to run one feature's spec and
  build stages through the conveyor (`npm run factory`); it writes no code, tests or specs.
- **Designer: Opus.** `pipeline-designer` writes the one design of a goal that every slice builds on
  (`docs/factory/design-stage.md`); it is the one worker on Opus, by the owner's ruling.
- **Workers: Sonnet, every other one.** The other worker agent definitions in agents-assemble `agents/` (a repository may override one with its own `.claude/agents/<name>.md`) say
  `model: sonnet`, the conveyor's station table (agents-assemble `src/factory/stations.ts`) fixes it, and every
  other dispatch the skills write passes `model: sonnet`. Don't raise a worker's tier; retry or
  re-scope it instead.
- **Search: Haiku.** A lookup (where a symbol, route, file, test or string lives; who calls what) goes
  to `code-search` with `model: "haiku"`, never to the built-in `Explore` or `general-purpose`
  agents. A search that needs judgement is a review, not a search: it stays with the Sonnet reviewer
  that owns it.

## Behavioral gate

The behavioral gate is **Playwright** (`@playwright/test`): end-to-end tests in `e2e/`, run against the built app.
The repository's `.claude/repo-profile.md` § Behavioral gate says how the app is served and what is stood in for.

**Test file conventions:**

- One spec file per feature: `e2e/<slug>.spec.ts`, the slug being the feature folder name.
- One test per `E2E-` row, its title starting with the id: `E2E-03: <what it checks>`. The single-test command
  (`npx playwright test e2e/<slug>.spec.ts -g "<E2E-id regex>"`) then runs exactly that check.
- Use relative paths with `baseURL`; never a hard-coded origin.
- Locate by role, label or text; use web-first assertions; never a fixed sleep.
- Each test starts from a fresh browser context and does not depend on another test's state.
- Traces are off by default; re-run a failing test with `--trace on` to debug.
- `playwright.config.ts` writes a JSON report to `process.env.VERIFY_PLAYWRIGHT_JSON` when it is set (the `verify`
  digest reads it).

**`manual` is the exception**, reserved for what no automated check can observe: what a screen reader announces, and
visual judgements that no assertion expresses. A `manual` check is run by a human and is reported as pending until they
do. Don't claim a UI or flow change works on the strength of typecheck, lint and build alone.

**Verification methods for an `E2E-` row:** `e2e` (the norm for runtime behaviour), `compiler` (typecheck, lint or
build proves it) or `manual`.

## Feature docs

Every feature owns one folder, `docs/features/<slug>/`. The slug is the folder name and never
changes; resolve it with `ls docs/features/<slug>`. No file name carries a date or a number.

| File | Written by | Committed |
| --- | --- | --- |
| `docs/requirements/<requirement-slug>.md` | `/help-discover-this` Mode A, `/agentic-discover` | yes |
| `docs/requirements/<slug>-intent.md` | `/agentic-intent` | yes |
| `docs/requirements/<slug>-acceptance.md` | `/agentic-accept` | yes |
| `docs/requirements/<slug>-thermos.md` | `/agentic-run` (thermos stage) | yes |
| `story.md` | `/help-discover-this` Mode B, `/agentic-discover` | yes |
| `spec.md`, `impact.md` | `/spec-this` (five parts; `spec.md` §8 is the Step list) | yes |
| `log.md` | rendered by `npm run factory -- complete <slug> --finish` (and `close`, `log` on demand) from `events.jsonl`, the DONE implementer/fix reports (decisions and deviations) and `.run-logs/<slug>/completion.md`; read by section: `## Decisions and deviations`, `## Completion` | yes |
| `.run-logs/<slug>/` (step packets, gate output, review reports, briefs, `stop.md`, `completion.md`) | `npm run step:packet`, `npm run factory`, `/spec-this`, `/agentic-run`; `completion.md` by the `factory-orchestrator` | no (git-ignored) |
| `.run-logs/<slug>/reports/<station>-<step\|feature>-a<N>.json` (validated worker reports), `.run-logs/<slug>/gate-<step>.json` (gate verdict and tree hash), `.run-logs/<slug>/run-id`, `.run-logs/factory.lock` | `npm run factory` (agents-assemble `src/factory/`) | no (git-ignored) |
| `docs/features/<slug>/events.jsonl` (one event per dispatch, fault, gate, red, commit, stop, completion) | `npm run factory` | yes (with the next task; the last events by `npm run factory -- complete <slug> --finish`) |

- **Standing context:** `docs/features/OVERVIEW.md` §1–3 only. Section 4 is only an index.
- **Orientation map:** `CLAUDE.md` (invariants, commands, routes, conventions), with `Reference.md` for detail on demand.
- **Design system** and **domain entry point:** named in the repository's `.claude/repo-profile.md` § Feature docs.
- **Verification vocabulary:** an `E2E-` check is `compiler`, `e2e` or `manual` (see § Behavioral gate). `e2e` is the norm for runtime behaviour; its test lives in the feature's spec file.
- Another feature is read only through its `spec.md`; never open another feature's `story.md`.

## Model roles and escalation

The chat session starts the run; the `factory-orchestrator` agent (Opus) drives a feature's spec and
build stages through the conveyor, which starts each worker as a headless leaf (`dispatch`). Each worker is handed paths (the story, the step packet, a findings
file), never pasted spec text. The orchestrator does not read the story, the spec or a packet. Each
worker's brief is its agent definition in agents-assemble `agents/` (a repository may override one with its own `.claude/agents/<name>.md`); every worker is Sonnet (§ Models).

| Role | Agent | Does | Never |
| --- | --- | --- | --- |
| Orchestrator (the chat session) | — | Starts a stage, hands over the slug, runs acceptance, thermos and the pull request of `/agentic-run`, updates the docs the workers cannot, rules on what the factory orchestrator could not settle in three decisions (three rulings per step, [docs/factory/stop-routing.md](factory/stop-routing.md)), never asks the user after the intent read-back | Writes production code or tests; reads the spec or a diff |
| Factory orchestrator | `factory-orchestrator` (Opus) | Runs `npm run factory` for one slug: `check-tree`, spec dispatches, `step` per task, `complete`, writes `completion.md`. After every failure it looks into what went wrong and decides who does what about it, at most three times per step; never restores or deletes a file itself (`discard` does, by path) | Writes code, tests or specs; reads the story, spec, a packet or a diff while everything passes; calls a step passed; merges; pushes to a protected branch |
| Spec writer | `pipeline-spec-writer` | Writes `spec.md` and `impact.md` from the story path; applies review findings from report paths; decides open questions itself and records them `[auto]`; revises the spec when a task is blocked on it | Rules against the story; commits |
| Spec reviewers | `spec-codebase-verifier`, `spec-cold-reader` | The independent review of a spec, one round (`/enhance-this-spec` runs the same two, up to two rounds) | Edit files |
| Test author | `pipeline-test-author` | Writes the failing tests for a Step's `E2E-` rows before any implementation | Writes production code |
| Implementer | `pipeline-implementer` | Makes the locked tests pass to the Step's contract, making and reporting its own implementation choices; in fix mode, fixes named findings | Changes what a test checks, makes a product decision, runs the mechanical gate, commits |
| Risk reviewer | `pipeline-risk-reviewer` | The one independent review of a high-tier task's diff, before it is committed (the conveyor's `step`) | Edit files; re-run typecheck, lint or the tests |
| Decomposer, story author, story reviewer | `pipeline-decomposer`, `pipeline-story-author`, `pipeline-story-reviewer` | `/agentic-discover`'s workers, conveyor stations `decompose`, `story-write`, `story-review`: the slices (at most six), one story per slice, one review of the stories against the intent | Write code; edit another slice's story; ask the user |
| Acceptance author, acceptance reviewer | `pipeline-acceptance-author`, `pipeline-acceptance-reviewer` | `/agentic-accept`'s workers, stations `accept-write`, `accept-review`: the intent's acceptance tests and their one review | Edit production code |
| Thermos reviewers | `thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent` | The branch review of an autonomous run, stations `thermos-bugs`, `thermos-quality` | Edit files |
| Feature reviewer | `pipeline-feature-reviewer` | Reviews the whole feature once, after the last task, the build and the feature's own spec. The only LLM review of the low-tier tasks, and the one worker that reads the whole spec | Edit files |

**What happens when something fails.** The command ends and says what went wrong, in full, with where the evidence is. It retries
and fixes nothing. The `factory-orchestrator` looks into it and decides freely: who does what, in what order, with what instructions. It
records why (`npm run factory -- decide`), has it done, and runs the same command again, so the same checks judge the result. After three
decisions on one step the chat session rules, which gives three more; after three rulings the step is left open for the owner, first in the
draft pull request ([docs/factory/stop-routing.md](factory/stop-routing.md)). The commands keep the count in `events.jsonl`, so it survives a restarted session.

**A blocked task is a failure like any other, and not a question for the user.** When a worker reports `BLOCKED`, the orchestrator
decides. When the spec is what is wrong it runs `npm run factory -- revise`: the spec writer settles the question (`[auto]`) and amends
the Step; the command commits the revision, discards the task's own work and run-log files, and the task starts again from a fresh packet.
At most two such revisions per feature, and three corrections of the plan alone.

**The pipeline is meant to run without the user.** What a failure can be called is in `docs/factory/conveyor.md` § Stops.

## Phases

A spec written since 2026-12-17 has five parts (`## 1. Scenarios`, `## 2. Decisions`, `## 3. Contract`,
`## 4. Test rows`, `## 8. Steps`; agents-assemble `skills/spec-this/references/output-template.md`) and no phases: its Steps
are one ordered list, each naming the test rows it writes. An older spec groups its Steps into phases
(`## Phase A — <name>`, each with a **Delivers** line listing the `TS-` and `E2E-` ids it completes). Phases order
the work; they are not review points. The one review of the whole feature runs at Completion.

## Gate risk tiers

Four checks stand between a Step and the pull request, and no more:

| Check | When | By |
| --- | --- | --- |
| Locked tests | every task with `E2E-` rows | a test author, before the code exists |
| Mechanical gate (`npm run check:task`) | every task | a script |
| Risk review | a high-tier task only, before its commit | `pipeline-risk-reviewer` |
| Feature review | once per feature, at Completion | `pipeline-feature-reviewer` |

The tier is computed by the gate script, never judged.

**High tier** when either holds:

- The Step's `Risk:` line says `high`. `/spec-this` sets it when the Step touches a path the repository's
  `.claude/repo-profile.md` § Gate risk tiers names as high risk, or an invariant in `CLAUDE.md`.
- An escalation trigger fired: a file outside the Step's manifest; a locked test changed in how it
  runs (`locked-test-edited`; a change to its titles or assertions fails the gate); the implementer
  reported a deviation; a test passed before the change; the script printed a
  warning the orchestrator could not clear. The script sees the first two itself; the orchestrator
  passes the others with `--escalate <reasons>` (comma-separated). More than about 150 changed
  non-test lines, or a Step of more than six non-test files, is a note for the feature review, not
  an escalation.

**Low tier** — everything else (the repository's profile lists its usual low-tier kinds). Nothing reviews the task on
its own: the mechanical gate passes it and the feature review reads its diff.

A diff that touches a sensitive path (the generic ones: `package.json`, `.github/**`, `.claude/settings.json`,
`.claude/agents-assemble.json`; the repository adds its own in `.claude/check-task.local.sh` through `high_paths`) is
named on the script's `TIER-REASONS` line as a note. It does not raise the tier by itself: the spec's `Risk:` line does.

### When to add a check back

Review yield is on record (the risk-review and feature-review reports under
`.run-logs/<slug>/reports/`, the events and decisions in `log.md`), so this is decided on data, not on
worry.

1. A defect a script check should have caught: fix the script.
2. A defect in an unreviewed low-tier task that reaches the pull request or the live site:
   `/spec-this` should have marked that kind of Step `high`. Add the kind to the rule above.
3. Two such defects within three consecutive features: turn the path note back into a tier rule (in the repository's
   `.claude/check-task.local.sh`) for the next two features, then re-evaluate.

**Calibration.** `/thermos` on a finished branch is the independent measure of what these checks let
through. Run it when you want that measure; the interactive pipeline does not run it, and an autonomous run
(`/ship-this`, `/agentic-run`) runs its two reviewers before the pull request.
