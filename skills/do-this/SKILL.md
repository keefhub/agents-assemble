---
name: do-this
description: "Build a feature from docs/features/<slug>/spec.md (Section 8), task by task, on the conveyor (`npm run factory`): the session dispatches the `factory-orchestrator` agent, which is the whole build procedure (setup, each task end to end, then the build, the feature's own e2e spec and one feature review). The run is autonomous: after every failure the agent decides who does what about it, at most three times per step, and what it cannot settle comes back to the session, which rules and resumes (node_modules/agents-assemble/docs/factory/stop-routing.md). Use when asked to run, execute or implement a feature's spec. State is on disk (commit trailers, events.jsonl), so a dead session resumes with the same command. Does not write specs (see spec-this)."
---

# /do-this

Build one feature from Section 8 of `docs/features/<slug>/spec.md`. Each `### Step N` block is one task. The procedure is the [`factory-orchestrator`](../../agents/factory-orchestrator.md) agent's, on the conveyor ([`node_modules/agents-assemble/docs/factory/conveyor.md`](node_modules/agents-assemble/docs/factory/conveyor.md)); this file only starts it and relays what it reports. This session never writes code or tests, never reads the spec, a packet or a diff, and passes paths only.

## Usage

```
/do-this <slug>            # build every task not yet committed, then Completion
/do-this <slug> local      # the same, but never push and never open a pull request
/do-this <slug> restart    # a fresh start: committed steps stay; `npm run factory -- discard <slug> current` throws away the unfinished step's own uncommitted work and run-log files (never anything else)
```

The run goes on, without asking, until the feature is complete or a stop. If the session dies, run the same command.

## Run

1. `docs/features/<slug>/spec.md` must exist, else offer `/spec-this`. If it has no Section 8 (`grep -c '^## 8' docs/features/<slug>/spec.md` is 0) it is thin: see **Thin specs**.
2. Dispatch the agent with the slug and the flags, nothing else:

   ```
   Agent(subagent_type: "factory-orchestrator", prompt: "Slug: <slug> [local] [restart]")
   ```

   Its setup (branch, `check-tree`, environment), spec stage, per-task `npm run factory -- step`, what it does after a failure, `complete` and stops are in its file; the limits behind them are in the commands (`node_modules/agents-assemble/docs/factory/conveyor.md`). Do not repeat them here.
3. Read its report (`STATUS`, steps done, auto-revisions, the decisions it made after failures, the stop token and detail path, the pull request, manual checks pending).

## Docs

Workers cannot edit `CLAUDE.md`, `Reference.md` or the profile. After the agent reports `DONE`, when the feature changed what they describe (a route, module or layout path, a persisted key, a runtime dependency, a documented component or token), this session updates the named section from `## Decisions and deviations` of `docs/features/<slug>/log.md` (`awk '/^## /{p=($0=="## Decisions and deviations")} p' docs/features/<slug>/log.md`), commits those paths as `docs(<slug>): update the docs`, and pushes unless `local`.

## Report

Tasks and commits, every failure and what was decided about it (`## Failures and what was decided` of `log.md`), every auto-revision and what it decided, the feature review verdict, the e2e result, and every **manual check still pending** by `E2E-` id; those were never run and must not be reported as passed. Add the decisions that `[auto]` tags in the spec made (`grep -c '\[auto\]' docs/features/<slug>/spec.md`).

## A stop (`STATUS: STOPPED`)

The agent has used its three decisions on a step, has sent a failure up early, or could not start. That is not a question for the user: this session rules, as [node_modules/agents-assemble/docs/factory/stop-routing.md](node_modules/agents-assemble/docs/factory/stop-routing.md) § What the chat session does with a STOPPED report says. Read `.run-logs/<slug>/stop.md` (and the `escalation.md` the report names), write the ruling to a file, and:

```
npm run factory -- decide <slug> --why <that file> --by chat
Agent(subagent_type: "factory-orchestrator", prompt: "Slug: <slug> [local]. Ruling: <that file>")
```

Three rulings per step (`decide` counts them and refuses a fourth). Then the step is left open: say so first in the report and in the draft pull request, with what fails, what was tried and what the owner has to decide. When the owner answers, record it with `--by owner` and dispatch the agent the same way. A stop from before the build (`dirty-tree`, `environment-not-ready`, `spec-blocked`) has no count and no `decide`: settle it as the table in that file says and run `/do-this <slug>` again. The draft pull request a stop opened is updated later, never waited on.

## Thin specs

A thin spec has no Section 8, so there is no packet and no conveyor run. It is short by definition: dispatch `pipeline-implementer` (`model: "sonnet"`) once per item of its **Implementation order** list with the path of `spec.md` and the item's number, run `npm run -s verify -- npm run typecheck` and the same for `lint`, `build` and `test` yourself (read each digest, not its log), commit by explicit path, skip the risk review, then run `npm run factory -- dispatch feature-review <slug> --brief <the build and test digests>`, write `.run-logs/<slug>/completion.md` (Summary, Verification, Manual checks pending, Follow-ups), run `npm run factory -- close <slug>` (it renders `log.md` and commits it with `events.jsonl`; `--no-push` when `local`), then `git commit --allow-empty -m "docs(<slug>): mark implementation complete"` and `git push -u origin HEAD` (not when `local`). `complete` is for a spec with Steps and refuses one without.
