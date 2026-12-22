<!-- agents-assemble: paste this into the repository's CLAUDE.md, below its own sections. The skills cite these
     sections of CLAUDE.md by name, so give each one:
       ## Layout        where things live (entry points, modules, tests)
       ## Domain facts  what the app is, who uses it and at what size (questions are sized for it), what it stores
       ## Invariants    the rules that break the app when broken
       ## Conventions   style and structure rules
     and keep "## Never violate" below. -->

## Which skill to use

Skills auto-activate from the prompt. This table is the tiebreaker when two look
plausible.

| Situation                                                                | Skill                        |
| ------------------------------------------------------------------------ | ---------------------------- |
| Something that used to work is broken; an error, stack trace, regression | `bugfix`                     |
| Capturing a defect observation before anyone diagnoses it                | `write-bug-report`           |
| A rough feature idea that needs stories + acceptance criteria            | `user-story-creator`         |
| **Existing** UI looks generic/dated and should be upgraded               | `redesign-existing-projects` |
| A **new** section/page/component being designed from scratch             | `design-taste-frontend`      |
| Signed-in app UI (admin panel, dashboard, internal tool): a consistent kit | `calm-ui-system`            |

The design pair splits on existing vs. new: reworking what is already on the
page is `redesign-existing-projects`; adding something that does not exist yet is
`design-taste-frontend`.

Requirement docs land in [requirement/](requirement/), specs in [spec/](spec/).
Those two folders are `user-story-creator` output. The feature pipeline below
uses `docs/` instead and never touches them.

| Situation                                                                  | Skill                |
| -------------------------------------------------------------------------- | -------------------- |
| A plain-language feature ask to split and give edge cases, with the user    | `help-discover-this` (only when the owner invokes it by name; never picked by default) |
| Take a vetted story to a pull request (spec, build, push, PR)               | `run-this`           |
| One story → `spec.md` + `impact.md` (also run by `run-this`)                | `spec-this`          |
| Build a spec's tasks (also run by `run-this`)                               | `do-this`            |
| Re-review a spec that was edited by hand                                    | `enhance-this-spec`  |
| A feature in plain words, one short interview, then hands-off to a reviewed pull request | `ship-this` |
| A goal stated once, run hands-off to one pull request                       | `agentic-intent` → `agentic-discover` → `agentic-run` |
| Check an autonomous goal's definition of done                               | `agentic-accept`     |
| Optional read-only audit of a branch (bugs + security; maintainability)     | `thermos`            |

---

## Never violate (feature pipeline reviewers enforce these)

- The **Invariants** above (this repository's own).
- **Pages and backend code follow `node_modules/agents-assemble/docs/code-structure.md`** when `.claude/agents-assemble.json` has `"codeStructure": true`. Read it before you plan, add or review a file under `src/` (or `app/`): one folder per domain, controller → business → data access, thin pages. The gate checks it.
- **A new dependency, devDependency or workflow file needs the owner's approval.**
- **Never `git add -A`, `git add .`, or `git commit -a`.** Stage explicit paths.
- **Playwright is the only test runner.** Specs live in `e2e/` and run against the built app.
- **Run only the feature's own e2e spec** (`npx playwright test e2e/<slug>.spec.ts`) — at feature completion and before pushing. Never the full suite as a gate.
- **Models: orchestrators Opus (the chat session and `factory-orchestrator`), workers Sonnet except the designer (`pipeline-designer`, Opus), file/code search Haiku.** Every search goes to the `code-search` agent with `model: haiku`. See `node_modules/agents-assemble/docs/workflow-profile.md` § Models.
- **Never commit or push to a protected branch** (`protectedBranches` in `.claude/agents-assemble.json`). Work on a feature branch and open a pull request into the base branch; a human merges. The agents-assemble guard hook refuses direct pushes, force pushes, `git add -A`, `git commit -a`, `--no-verify`, `.env` access and a pull request to any other base.
- **No secret values in the repo, pages or logs.** Never read, print or edit `.env*`.

---

# AI Agent Implementation Workflow

Features are implemented one at a time from stories in [docs/features/](docs/features/), driven by
AI coding agents. Follow this loop for any task that says "implement the next feature," "continue
implementation," "run this story," or similar. A one-off bug fix, content edit or unrelated request is
not part of the loop: make the change (`bugfix` for defects) and commit it on a feature branch.

## Models, sessions and escalation

The chat session orchestrates; leaf subagents do the work. Roles and the escalation chain are in
`.claude/repo-profile.md` § Model roles and escalation.

- **The orchestrators run on Opus (the chat session and the `factory-orchestrator` agent), the designer on Opus, and every other worker on Sonnet.**
  `.claude/settings.json` sets Opus for the session; lookups go to the `code-search` agent (Haiku); the worker agent definitions in `.claude/agents/` and the
  conveyor's station table say `sonnet`.
- **The chat session starts a run; the `factory-orchestrator` agent (Opus) runs the build through the conveyor.**
  `npm run factory -- step` runs one task end to end and starts each worker headlessly, so the chat
  session does not dispatch them. Neither writes production code or tests; the session decides every stop and blocker itself ([stop-routing.md](node_modules/agents-assemble/docs/factory/stop-routing.md)) and does not ask the user.
- **Workers are handed paths, never pasted text.** The spec writer gets the path of `story.md`; a
  task's workers get the path of its step packet (`npm run step:packet`), which is the Step, the spec's
  Decisions and Contract and the Step's test rows copied out of `spec.md`. The orchestrator does not read the story, the spec or a packet,
  so its context stays small across a whole feature.
- **One worker writes the tests, another makes them pass, a third reviews.** Independence comes from
  a fresh context, not from a stronger model.
- **State is on disk.** The `Factory-*` commit trailers, `docs/features/<slug>/events.jsonl` and
  `.run-logs/<slug>/` (reports, briefs, `stop.md`) make a run resumable, and `log.md` is rendered from them:
  if a session dies or its context grows too large, start a new one and run the same command.
- **The pipeline runs without the user.** An implementer makes its own implementation choices and
  reports them. A product question (what the visitor sees, what content is published) is decided by
  the spec writer and recorded in the spec as `[auto]`; a task blocked on the spec triggers an
  automatic spec revision, at most twice per feature. The user is never asked after the intent read-back: every stop and blocker goes back to the orchestrator, which decides it and carries on ([stop-routing.md](node_modules/agents-assemble/docs/factory/stop-routing.md), owner's ruling). The user audits the `[auto]` decisions in the pull request.

## Source of truth

- This file is the orientation map. Read it before searching the repo; `Reference.md` is the on-demand deep detail.
- [docs/features/OVERVIEW.md](docs/features/OVERVIEW.md) §1–3 (Product Overview, Confirmed Requirements, Assumptions to Confirm) are standing context — re-read them before implementing any feature.
- The design system is the token set `.claude/repo-profile.md` § Feature docs names, described in `Reference.md`.
- Each `docs/features/<slug>/story.md` is one unit of work; its Gherkin scenarios are the acceptance criteria.
- `.claude/repo-profile.md` holds the pipeline's repo facts — verification commands, behavioral gate, layers, known-dirty paths, gate risk tiers.

## Pipeline

```
plain-language requirement
  → /help-discover-this "<requirement>"   impact analysis + feature split → docs/requirements/<slug>.md
  → /help-discover-this <feature-slug>    edge cases brainstormed with the user → docs/features/<slug>/story.md
  → /run-this <feature-slug>              the chat session orchestrates the rest, handing each stage a path:
      /spec-this                          story.md → spec writer → two reviewers, once → spec.md + impact.md
      /do-this                            spec.md §8 → per task: packet, tests, implementation, gate, commit; one feature review
      pull request                        one pull request into the base branch; a human merges
```

Outside the main line: `/enhance-this-spec` re-reviews a spec that was edited by hand, and `/thermos`
audits a branch.

- **`/help-discover-this`** is the only interactive way a new `story.md` gets written, and it runs only when the owner invokes it by name (`disable-model-invocation`); the default way in is `/ship-this`. Never hand-author a story, and never run `/spec-this` against a prose requirement. It never writes code or commits. When a story is vetted it offers `/run-this`. The other way a story gets written is `/agentic-discover`, which works from a ready intent file (see Autonomous runs).
- **`/run-this`** chooses the next stage from what is on disk (no `spec.md` → the spec stage; a spec with no `docs(<slug>): mark implementation complete` commit → the build stage; otherwise the pull request), pushes after each stage with a plain `git push`, and opens one pull request into the base branch when every slug is complete. It never merges. `local` turns pushing and the pull request off. `/spec-this` and `/do-this` can also be run on their own.
- **`/spec-this`** hands the story path to the `pipeline-spec-writer` subagent, which writes `spec.md` (five parts: Scenarios, Decisions, Contract, Test rows, Steps; about 5,000 words, `check:spec` fails it above 7,500) + `impact.md` (§8 is the Step list). The orchestrator then dispatches two read-only reviewers, once, and hands their reports back to the writer as paths. Thin features (≤2 scenarios, no new storage key or module boundary) get a short note and no review.
- **`/do-this`** starts the `factory-orchestrator` agent, which builds the whole feature on the conveyor, task by task. Per task `npm run factory -- step` writes the packet, has the test author write failing tests, checks they fail, has the implementer make them pass, runs the mechanical gate (`npm run check:task`) and commits; a failed task stops with a draft pull request, and a blocked one goes to `npm run factory -- revise` (at most two spec revisions, then a stop). A risk reviewer reviews a task before its commit only when its Step says `Risk: high` or the task escalated. `npm run factory -- complete` then runs the build and **the feature's own e2e spec** (never the full suite) and one feature review, each with at most one completion fix that may change the Files of any Step of the slice, and ends with the `mark implementation complete` commit. It needs a clean working tree. The limits and the stop tokens are in code (agents-assemble `src/factory/`), documented command by command in `node_modules/agents-assemble/docs/factory/conveyor.md`.
- **Four checks, no more:** locked tests, the mechanical gate, the risk review of a high-risk task, and the feature review (the profile § Gate risk tiers). `/thermos` and `/enhance-this-spec` are deeper reviews you run by hand when you want one; an autonomous run (`/ship-this`, `/agentic-run`) also runs the thermos review itself before its pull request.
- **Decisions are recorded, not asked.** The spec writer tags each question it settled `[auto]` in the spec's Decisions; audit them with `grep -rn '\[auto' docs/features/`. A decision that narrows a capability the intent or story names is tagged `[auto: narrows …]` and listed first in the pull request; one that narrows the definition of done stops the build for the owner ([decisions.md](node_modules/agents-assemble/docs/factory/decisions.md)). A decision never drops or weakens a scenario of the story. A user's ruling is recorded as `[human]`.
- **E2E is the feature's own spec only.** Behavioural checks are Playwright tests in `e2e/<slug>.spec.ts` (`E2E-NN:` titles) against the built site. Run `npx playwright test e2e/<slug>.spec.ts` at feature completion and before pushing. The full suite (`npm run test:e2e`) is optional, on request, and never in CI. `compiler` and `manual` checks cover the rest; `manual` ones are reported as pending.

## Implementation order

Populated by `/help-discover-this` and `/agentic-discover` as features are added — keep it in sync with `docs/features/OVERVIEW.md` §4.

| Order | Feature story | Why it goes here |
| ----- | ------------- | ---------------- |

Do not reorder or skip features without an explicit user request. Do not implement scenarios beyond what's written.

## Autonomous runs

An alternative to the interactive loop above, for a goal the user states once and does not want to be
asked about again (for example in a cloud session). Every rule in "Never violate" still holds, and the
guard hook is unchanged.

```
/ship-this "<feature>"      the usual way in: a short interview, then the skills below, hands-off, to a pull request
/agentic-intent <slug>      the user is interviewed once; writes docs/requirements/<slug>-intent.md
/agentic-discover <slug>    decomposes the goal, writes the stories ([auto] / [human: intent §N])
/agentic-run <slug>         design (one for the whole goal), spec, build, acceptance, thermos review; one branch, one pull request into the base branch
/agentic-accept <slug>      the intent's definition of done as end-to-end tests (run by /agentic-run)
```

- **The intent file is the user's whole input.** Its "Pre-approved decisions" (§4) are the only approvals an autonomous run may treat as the user's: a new dependency, an external service, or any other choice the pipeline would otherwise stop and ask about. Anything not listed still stops the run. Secret values are never in the file and never set by an agent (§7).
- **The agent decides what it would have asked.** Those decisions are tagged `[auto]`; what the intent rules is tagged `[human: intent §N]` and is never overridden. A story's non-goals and hard constraints (intent §3, §5) bind every slice. Append to the order table and `OVERVIEW.md`; never reorder.
- **One branch, one pull request.** All slices are committed on one feature branch, in order; the pull request targets the base branch and has a section per slice. A stop no intent decision settles (a task failed twice, two spec revisions used up, a failed feature review or intent acceptance, a rejected push) goes back to the orchestrator, which decides it and carries on ([stop-routing.md](node_modules/agents-assemble/docs/factory/stop-routing.md)); a draft pull request a stop opened is updated, never waited on, and re-running the same command resumes from disk. A human merges.
- **Never** per-slice branches, stacked pull requests, a secret in the repo, a loosened test to pass a stop, or anything marked ready while acceptance or the thermos review is red or unrun.

## Per-feature loop

`/run-this <slug>` runs these in order; each can also be run on its own.

1. **Check status and the tree.** `git log --oneline --grep="^feat(<slug>)"` confirms the feature isn't already committed. The branch is a feature branch and the working tree is clean, apart from a story that was just written.
2. **`/spec-this <slug>`** → `docs/features/<slug>/spec.md` and `impact.md`, committed. Open questions are decided and tagged `[auto]`.
3. **`/do-this <slug>`** → runs every task of Section 8 in one session, then Completion. If the session dies, run the same command: the commit trailers say where to resume (`npm run factory -- brief <slug>`).
   - **Finishes** (every task ticked, `docs(<slug>): mark implementation complete` committed) → next feature. Report any `manual` checks left pending; they were never run.
   - **Blocked task.** A worker reports `BLOCKED` or a Stop-if condition → `npm run factory -- revise` has the spec writer decide it, commits the revised spec and discards the task's work, and the task restarts. No question to the user.
   - **Stops.** The reasons are listed in `node_modules/agents-assemble/docs/factory/conveyor.md` § Stops; the orchestrator decides each one and resumes ([stop-routing.md](node_modules/agents-assemble/docs/factory/stop-routing.md)); the user is not asked. Do not retry blindly. A ruling that changes what is built goes in through `/spec-this <slug> revise`, then `/do-this <slug>`.
   - **Feature review.** After the last task, the build and the feature's own spec, one reviewer checks the whole feature's diff against the spec, including the tasks that had no reviewer. Blocking findings are fixed before the feature is marked complete.
4. **Pull request** → one pull request into the base branch, opened by `/run-this`, following `.github/pull_request_template.md`. A human merges.

Never let a failing build reach git history. Progress is derived from `git log` commit prefixes, not a status file.
