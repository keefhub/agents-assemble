# Stop routing: who decides after a failure

Owner's rulings (2026-12-18 and 2026-12-31). Nothing in the factory fixes, retries or routes a failure by itself, and
nothing waits for the owner while somebody else can still decide.

1. **While everything passes, the path is code.** `step` and `complete` walk it.
2. **Every failure goes to the `factory-orchestrator` agent**, the first one as much as the third: a timeout, a broken
   answer, a red check, the gate, a rejected review, a blocked worker. It is told what went wrong, in full and in plain
   words, and where the evidence is. Nobody has named a cause for it.
3. **It decides freely** who does what, in what order, with what instructions. There is no list of routes. Workers only
   work; reviewers are read-only and their findings go to it.
4. **Three decisions per failed step**, whatever they were. Then the chat session rules. Each ruling gives the agent three
   more. After three rulings the step is left open for the owner.
5. **The checks decide whether it passed.** No decision and no ruling can.

The **chat session** is the one that started the run (`/ship-this`, `/agentic-run`, `/do-this`).

## The limits

| Who | How many | Counted by |
| --- | --- | --- |
| `factory-orchestrator` | 3 decisions per failed step, a plain rerun included | `npm run factory -- decide <slug> --why <file>` |
| The chat session | 3 rulings per failed step, each giving 3 more decisions | `... decide <slug> --why <file> --by chat` |
| The owner | after that | `... decide <slug> --why <file> --by owner`, which starts the count again |

The count belongs to the step, not to the kind of failure, and ends when the step is committed. The completion (the e2e
run and the feature review after the last step) has a count of its own. Every decision is an event with its first line, is
kept in full in `.run-logs/<slug>/decisions/` and is shown in `log.md`, so the pull request says who decided what, why, and
what came of it. A failure nobody has decided refuses `step`, `send`, `revise` and `complete --verify` (`needs-a-decision`).

The agent may send a failure up before its three are used: when it touches another slice or the goal, or when only the
owner can fix it.

## What the chat session does with a STOPPED report

1. **Read** `.run-logs/<slug>/stop.md` (what went wrong, what was decided before, what came of each) and the
   `escalation.md` the report names. It may read whatever else helps. It still writes no production code or tests itself.
2. **Rule.** Three decisions have failed, so say something they did not: what the cause is, or what to give up, split or do
   in another order. A ruling that changes what is built is recorded in the spec as `[auto: orchestrator]`, through the
   agent's `revise`. Write it to `.run-logs/<slug>/briefs/ruling-<n>.md` and record it:
   `npm run factory -- decide <slug> --why <that file> --by chat`.
3. **Dispatch the agent again** with the slug, the flags and `Ruling: <that file>`. It carries the ruling out with its next
   three decisions. A failure that was sent up early with decisions left is ruled on the same way.
4. **A command the chat session runs itself** (`thermos-fix`, and the `complete` inside it) fails the same way: dispatch the
   agent with the slice's slug and `Failed: <the command>`. It decides and runs the command again.
5. **After the third ruling**, or when only the owner can settle it, the step stays open. It is listed first in the pull
   request, which stays a draft: what fails, what was tried, and what the owner has to decide. Keep the work for them: copy
   the changed files (`git status --short`) and the step's reports to `.run-logs/<slug>/open-step-<N>/`, then
   `discard <slug> current`. Go on with the next slice only when it does not build on the open one.

**Draft pull request.** With `--pr`, a failing command opens it once the agent's decisions are used, not before. The run
continues on the same branch, and the pull request step updates it. It is never a reason to wait.

## Stops outside a step

These have no step and no count in code. They come before the build, or from a stage the chat session runs itself, so the
chat session decides them, at most three times for the same stop on the same slice, and then leaves the item open as above.

| Stop | The chat session's decision |
| --- | --- |
| `dirty-tree` | Commit the run's own leftover files by path, or `discard` an interrupted step's work, then run again. |
| `environment-not-ready` | Fix the cause (reinstall, rebuild, a missing browser), then run again. |
| `spec-blocked` in the spec stage | Decide the open question and send it as a ruling (`spec-revise --reason ruling`). |
| `narrows-done`, `narrows-malformed` | Remove the narrowing: have the spec writer (or the story author, for a story) build the full capability the intent names, or correct the tag. Never drop part of the definition of done. |
| `needs-owner-decision` | Choose the way that needs nothing intent §4 does not approve: no new dependency, setting or outside service, and no secret. Record it as `[auto: orchestrator]` and continue. A human-only item (§7) is listed in the pull request. It is never waited for. |
| `design-failed`, `design-incomplete` | Dispatch the `pipeline-designer` with a brief naming the failure, to amend the design and its structure-only tests, then run the design stage again. |
| `acceptance-failed`, `thermos-failed` | Turn each failing outcome or open finding into a fix Step with `thermos-fix`, then run acceptance or thermos again. |

## What no decision may do

- No secret is written and `.env` is never read. A setting only the owner can set is listed in the pull request, and
  the run goes on without it (the stand-in in tests, the feature off without its key).
- Nothing outside intent §4 is added (dependency, setting, outside service). Pick a way without it.
- No test's behaviour assertion is loosened, skipped or deleted to get past a failure. What an old test checks changes only
  with a Decision of the spec that contradicts it: the Step's `Retires`, or a test author sent with `--decision`
  ([conveyor.md](conveyor.md#send)). A step's own locked test changes only through the test author. The risk review judges
  each such change. A structure-only assertion may be amended through the designer, as `/agentic-run` § Thermos stage says.
- No force push, no merge, no approval and no push to `develop`, `main` or `master`. A human still merges.
