# Steps — the template

Part 5 of `spec.md`, under `## 8. Steps`. `/do-this` runs it one Step at a time, test first: a test author writes
the failing tests for the rows a Step names, the implementer makes them pass without editing them, the gate checks
the diff. Review criteria are in [gates.md](gates.md).

**The tests hold the implementer to the behaviour; the Step only says what to build and in what order.** The
implementer is a capable model handed the step packet (`node_modules/agents-assemble/src/sh/step-packet.sh`: the Decisions, the Contract, this
Step and the test rows it names) and the repo. It chooses internal names, private helpers and structure. A Step
that dictates the code is slower to write, slower to review and no safer.

## Step block

```markdown
### Step 2 — <outcome in one line>

- **Tests:** E2E-03, E2E-04          <!-- or "none" for a Step that writes no test -->
- **Depends on:** Step 1             <!-- or "none" -->
- **Files:**
  - add `<path/to/new-module>`
  - change `<path/to/existing-module>`
  - change `e2e/<slug>.spec.ts`
- **Retires:**                       <!-- only when a Decision makes older tests obsolete; else leave it out -->
  - replace `e2e/<older>.spec.ts` "E2E-05: <the old test's title>" — D4
  - remove `e2e/<older>.spec.ts` "E2E-06: <the old test's title>" — D4
- **Risk:** low — <one-line reason>   <!-- or: high — implements the "<safety fact>" of impact.md -->
- **Verify:**
  - `npx playwright test e2e/<slug>.spec.ts -g "E2E-03|E2E-04"` → 2 passed
- **Stop-if:** <a premise the Step relies on; if it is false the spec is wrong>   <!-- or "none" -->
- **Notes:** <optional: one or two lines the Contract does not already say, such as which shared piece this Step
  extends first>
```

## Rules

- **Name test rows, never copy them.** `Tests` lists ids; the rows live once, in `## 4. Test rows`, and the packet
  copies the named ones out. `check:spec` fails a Step that holds a `| E2E-NN |` row or repeats a row's Start,
  Action or Expected text.
- **No pseudocode, no function bodies.** A signature or a shape other code depends on goes in the Contract, once.
  A short snippet is allowed only for boundary-prone logic (a rounding rule, a regex), in the Contract.
- **One Step is one coherent slice**, usually two to six non-test files. Prefer fewer, larger Steps: each costs a
  test author, an implementer and a gate run. Split where a later Step needs an earlier one finished, or to isolate
  a `high` Risk part.
- **Files** says `add`, `change`, `delete` or `remove` per path. A `change` path exists (or an earlier Step adds it);
  an `add` path is free. Never a path `impact.md` marks `don't-touch` or `read-only`. The gate fails a diff outside
  the list, so list every file the Step may need.
- **A standing document's amendment rides with the code that makes it true**: `CLAUDE.md`, `Reference.md` or
  `.claude/repo-profile.md` goes in the Files of the last Step whose code it describes, with the wording in the
  Contract or the Step's Notes. A Step that changes no test file gets no test author and no red check.
- **Every e2e row is written by exactly one Step** (the one whose `Tests` names it, which also lists the feature's
  spec file under Files) **and run by some Verify.** Verify is the exact single-test command with the expected
  result, or a `manual` step with the route, input and expected observation. Not lint or build: the gate runs those.
  A command that runs several spec files passes `--workers=1`. A Step that writes no test verifies with
  `npm run typecheck`.
- **Retires** lists each older test a Decision contradicts: `replace` (the behaviour has a new form; the test author
  writes the new test under a new title) or `remove` (nothing is left to check), the file, the exact title and the
  Decision. The file is also under Files as `change` (or `delete`). Find them with
  `npm run factory -- affected --slug <slug>`. A test that merely fails is not obsolete: only a Decision retires one.
  The gate sends such a Step to the risk review.
- **Risk** is `high` when the Step implements a safety fact from `impact.md` or a rule about who may see or change
  data, `low` otherwise, then a reason. A `high` Step gets one independent review before its commit.
- **Stop-if** names a premise the Step relies on (a function exists, a guard is present).
- **No product decision is left to a Step.** What the owner sees, what is stored and who may do what are settled in
  the Decisions or the Contract. An implementation choice is the implementer's; it reports the ones worth knowing.
