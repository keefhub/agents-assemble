# agents-assemble

*where virtual workers work tirelessly*

[![ci](https://github.com/keefhub/agents-assemble/actions/workflows/ci.yml/badge.svg)](https://github.com/keefhub/agents-assemble/actions/workflows/ci.yml)

**To set it up,** run this in the root of your repository, on a new branch:

```bash
npx github:keefhub/agents-assemble init
```

Then follow the steps it prints. You need Node 22 or later, git and a `package.json`
([details and options](#set-up-a-repository)).

agents-assemble is a feature pipeline for [Claude Code](https://code.claude.com) that any repository can share. You
describe a feature in plain words and answer one short interview. From there a team of AI workers takes it to a
reviewed pull request without asking you anything else:

- writes the goal down and splits it into slices
- designs the slices together
- specifies each slice
- builds each slice test-first, one small step at a time
- checks the result against what you asked for
- audits the whole branch
- opens one pull request

A human still merges.

The workflow lives here, in one place. A repository that uses it keeps only its own facts: its branches, its commands,
its house rules. A fix to the pipeline reaches every repository on its next upgrade.

---

## Set up a repository

One command brings a new or existing repository up to the standard kept here: the feature pipeline with its skills,
agents and rules, and [GitHub Actions CI/CD](blueprints/ci-cd/README.md) that fits what it finds: the language, the
database and its migration tool, and the host. The pipeline runs as npm scripts, so it needs a `package.json`; the CI/CD
alone works in any language, with `npx github:keefhub/agents-assemble cicd` ([its own README](blueprints/ci-cd/README.md)).

A new project needs its app first (for example `npx create-next-app@latest .`). Then, from the repository root on a new
branch:

```bash
npx github:keefhub/agents-assemble init
```

It writes the files, installs the packages and prints the few steps left. It adds what is missing, never replaces what
is there, and never commits or pushes, so it is safe on an existing repository and safe to run again.

Most repositories need no options:

| Option | What it does |
| --- | --- |
| `--dry-run` | Shows the plan and changes nothing |
| `--production <branch>` | The live branch. Default: the remote's default branch, else `main` or `master`, whichever exists |
| `--staging <branch>` | The branch pull requests go into. Default `develop` |
| `--production-url`, `--staging-url` | The site's addresses, to check it after each deploy |
| `--no-cicd` | The pipeline only |
| `--no-install` | Writes the files without installing the packages |
| Any other | Passed to the CI/CD blueprint ([options](blueprints/ci-cd/README.md#options-of-initmjs)) |

---

## Contents

- [Set up a repository](#set-up-a-repository)
- [How it works](#how-it-works)
  - [The pipeline](#the-pipeline)
  - [The conveyor: one step, end to end](#the-conveyor-one-step-end-to-end)
  - [Who does what](#who-does-what)
  - [The four checks](#the-four-checks)
  - [When something goes wrong](#when-something-goes-wrong)
  - [State lives on disk](#state-lives-on-disk)
- [How a repository uses it](#how-a-repository-uses-it)
  - [Requirements](#requirements)
  - [1. Enable the plugin](#1-enable-the-plugin)
  - [2. Install the package](#2-install-the-package)
  - [3. Add the repository's own files](#3-add-the-repositorys-own-files)
  - [4. Ship a feature](#4-ship-a-feature)
- [Reference](#reference)
  - [Skills](#skills)
  - [Agents](#agents)
  - [Conveyor commands](#conveyor-commands)
  - [Configuration: `.claude/agents-assemble.json`](#configuration-claudeagents-assemblejson)
  - [The repository's own gate rules](#the-repositorys-own-gate-rules)
  - [The guard hook](#the-guard-hook)
  - [What the pipeline writes](#what-the-pipeline-writes)
- [Upgrading and versions](#upgrading-and-versions)
- [Troubleshooting](#troubleshooting)
- [Developing agents-assemble](#developing-agents-assemble)
- [Repository layout](#repository-layout)

---

## How it works

### The pipeline

`/ship-this "<feature>"` is the usual way in. It runs every stage below in order and resumes from disk if a session
dies. Each stage can also be run on its own.

```mermaid
flowchart TD
    A(["You: /ship-this &quot;a feature in plain words&quot;"]) --> B["<b>Interview</b><br/>edge cases, what must never happen,<br/>what done means, what may be added"]
    B --> C["<b>Intent</b> · /agentic-intent<br/>docs/requirements/&lt;goal&gt;-intent.md"]
    C --> D["<b>Stories</b> · /agentic-discover<br/>decomposer → one story per slice → story review"]
    D --> E["<b>Design</b> · one per goal<br/>modules, boundaries, shared helpers<br/>(designer on Opus, design review)"]
    E --> F

    subgraph F["<b>For each slice, in order</b>"]
        direction TB
        F1["<b>Spec</b> · /spec-this<br/>spec writer → two reviewers → spec.md"] --> F2["<b>Build</b> · /do-this<br/>the conveyor, step by step"]
        F2 --> F3["<b>Completion</b><br/>build · the slice's e2e spec · feature review"]
    end

    F --> G["<b>Acceptance</b> · /agentic-accept<br/>the definition of done as Playwright tests"]
    G --> H["<b>Thermos</b> · /thermos<br/>bugs and security · code quality<br/>blocking findings fixed"]
    H --> I(["<b>One pull request</b> into the base branch<br/>ready if all green, draft if not"])
    I --> J["After-action review<br/>of the run, from its own records"]

    classDef you fill:#fde68a,stroke:#b45309,color:#000
    classDef pr fill:#bbf7d0,stroke:#15803d,color:#000
    class A you
    class I pr
```

You are asked questions only in the interview. After that, every question the workers would ask is decided by the
agent and recorded as `[auto]` in the spec's Decisions, so you can audit it in the pull request
(`grep -rn '\[auto' docs/features/`). A decision that would narrow something the intent names is tagged
`[auto: narrows …]` and listed first in the pull request.

There is one other way in:

| You have | Run | What happens |
| --- | --- | --- |
| A feature in plain words | `/ship-this "<feature>"` | Everything above |
| A rough requirement to explore together | `/help-discover-this "<requirement>"` | An interactive impact analysis and edge-case session that writes vetted stories. Then `/spec-this <slug>` and `/do-this <slug>` |

### The conveyor: one step, end to end

A spec's last part is a list of small **Steps**. Each Step names the files it may touch, the test rows it covers, a
risk level and the commands that verify it. The conveyor (`npm run factory -- step <slug> <N>`) runs one Step
end to end with fresh, headless workers. No worker sees another's context. They hand each other file paths, never
pasted text.

```mermaid
sequenceDiagram
    autonumber
    participant O as Factory orchestrator (Opus)
    participant C as Conveyor CLI
    participant T as Test author (Sonnet)
    participant I as Implementer (Sonnet)
    participant G as Mechanical gate
    participant R as Risk reviewer (Sonnet)

    O->>C: factory step <slug> <N>
    C->>C: step packet: the Step, Decisions, Contract, its test rows
    C->>T: write the failing tests (packet path)
    T-->>C: DONE, tests written
    C->>C: red check: every new test must fail before the code
    Note over C: the tests are now locked
    C->>I: make the locked tests pass (packet path)
    I-->>C: DONE, with decisions and deviations
    C->>G: check:task (typecheck, lint, build, the Step's tests, static rules)
    G-->>C: MECH PASS · TIER high or low
    opt high tier (Risk high, or an escalation)
        C->>R: review the uncommitted diff
        R-->>C: PASS, or findings (read-only)
    end
    C->>C: commit feat(<slug>): step N … with Factory-* trailers
    C-->>O: FACTORY: step OK committed <sha>
    Note over O,C: anything that fails ends the command:<br/>the orchestrator is told what went wrong and decides
```

**That path is fixed only while everything passes.** When anything fails (a worker that runs out of time, a red check, the
gate, a rejected review, a blocked worker), the command stops and tells the **factory orchestrator** what went wrong, in
full, with where to look. Nothing is retried or fixed by itself, the first time included. The orchestrator looks into it
and decides freely: send the implementer or the test author with its own instructions, have the spec revised, throw the
work away, or clean up a leftover server and run it again. It records why, and the same checks judge the result. It cannot
call a step passed, and an old test may only change what it checks with a Decision of the spec that contradicts it, which
the risk review confirms.

The limits are counted on disk: **3 decisions per failed step**, then the chat session rules, **3 rulings** of 3 more
decisions each, and then the step is left open for you. Specs have their own: **2 revisions and 3 plan corrections per
feature**. Every decision, its reason and what came of it is in the feature's `log.md`.

### Who does what

The model tier follows the role and never changes for a task: when work fails, it is re-scoped or given to another worker instead.

```mermaid
flowchart LR
    subgraph OPUS["Opus: decides"]
        S["Chat session<br/>(orchestrator)"]
        FO["factory-orchestrator"]
        DE["pipeline-designer"]
    end
    subgraph SONNET["Sonnet: writes and reviews"]
        W1["spec writer · test author · implementer"]
        W2["decomposer · story author · acceptance author"]
        W3["every reviewer"]
    end
    subgraph HAIKU["Haiku: looks up"]
        CS["code-search"]
    end
    S --> FO --> W1
    S --> W2
    S --> DE
    FO --> W3
    S -.-> CS
    W1 -.-> CS
```

- **Orchestrators never write production code or tests.** While everything passes they read no spec and no diff, which
  keeps their context small across a whole goal. After a failure the factory orchestrator reads whatever helps it decide.
- **Independence comes from fresh context**, not a stronger model. One worker writes the tests, another makes them
  pass and a third reviews.

### The four checks

Four checks stand between a Step and the pull request, and no more:

| Check | When | By |
| --- | --- | --- |
| **Locked tests** | Every Step with test rows | A test author, before the code exists; the red check proves the tests fail first |
| **Mechanical gate** (`npm run check:task`) | Every Step | A script: typecheck, lint, build, the Step's tests, then static rules |
| **Risk review** | High-tier Steps only, before the commit | `pipeline-risk-reviewer` |
| **Feature review** | Once per slice, at completion | `pipeline-feature-reviewer` reads the whole slice's diff against its spec |

An autonomous run adds the goal's **acceptance tests** and the **thermos** branch audit before the pull request.

The tier is computed by the gate, never judged. A Step is **high** when its spec says `Risk: high` or an escalation
fired:

- a file changed outside the Step's manifest
- a locked test changed in how it runs
- an old test was replaced, removed or repaired, or a locked one changed by the test author
- the implementer reported a deviation
- a test passed before the code existed

The gate's generic checks:

| Label | Fails when |
| --- | --- |
| `RUN` | `npm run typecheck`, `npm run lint:new`, `npm run build` or one of the Step's own test commands fails (cheapest first; a failure skips the rest) |
| `MANIFEST` | A path changed that the Step's **Files** list does not name |
| `LOCKED` | A locked test's titles or assertions changed (a change to how it runs is only a warning and an escalation) |
| `SILENCED` | Added code carries `@ts-ignore`, `eslint-disable`, `.skip(`, `.only(` and the like |
| `E2E` | A test row the Step names has no `E2E-NN:` test, or a test carries an id the Step does not name |
| `DEPS` | Dependencies changed and the Step does not list `package.json` |
| `PROTECTED` | An `.env*` file or a staged known-dirty path is in the diff |
| `NAMING` | A new e2e spec is not named `e2e/<feature-slug>.spec.ts` |
| *yours* | Whatever the repository's [own gate rules](#the-repositorys-own-gate-rules) fail |

### When something goes wrong

Nothing waits for you while somebody else can still decide.

```mermaid
flowchart TD
    X["Something fails<br/>the command stops"] --> Y["stop.md: what went wrong, in full,<br/>and where the evidence is"]
    Y --> O{"<b>factory-orchestrator</b><br/>looks into it and decides:<br/>who, in what order, with what instructions"}
    O -- "up to 3 decisions per step" --> W["A worker · a spec revision ·<br/>start the step over · clean up and rerun"]
    W --> R["The same command again:<br/>the same tests, gate and review"]
    R -- passes --> OK(["committed"])
    R -- fails --> Y
    O -- "3 used, or it concerns more than this step" --> S{"<b>Chat session</b> rules<br/>up to 3 times"}
    S -- "3 more decisions" --> O
    S -- "3 rulings used, or only you can settle it" --> E["Left open for you:<br/>first in the draft pull request"]
```

What a failure can be called is listed in [docs/factory/conveyor.md § Stops](docs/factory/conveyor.md); who decides, and
the limits, are in [docs/factory/stop-routing.md](docs/factory/stop-routing.md).

### State lives on disk

A run survives a dead session. Run the same command again and it picks up where it stopped. The state it reads:

- `Factory-*` commit trailers (`Factory-Step: demo/3`, `Factory-Run: …`) say what was committed.
- `docs/features/<slug>/events.jsonl` holds one event per dispatch, red check, gate, commit, failure and decision. It is committed.
- `.run-logs/<slug>/` holds step packets, worker reports, briefs, gate verdicts and `stop.md`. It is git-ignored.
- `docs/features/<slug>/log.md` is rendered from those records at the end.

---

## How a repository uses it

[`aa init`](#set-up-a-repository) does steps 1 to 3 below, except filling in the facts. They are written out here to explain what it adds, and for doing it by hand.

agents-assemble comes in two parts, both from this repository. The **plugin** gives Claude Code the skills, agents and
guard hook. The **npm package** gives the repository the conveyor and the gate that those skills call.

```mermaid
flowchart LR
    subgraph AA["keefhub/agents-assemble"]
        direction TB
        P[".claude-plugin/<br/>skills/ · agents/ · hooks/"]
        N["bin/aa.mjs · src/<br/>docs/ · templates/"]
    end

    subgraph R["Your repository"]
        direction TB
        S[".claude/settings.json<br/>enabledPlugins"]
        K["package.json<br/>devDependency + scripts"]
        CFG[".claude/agents-assemble.json<br/>.claude/repo-profile.md<br/>.claude/check-task.local.sh<br/>CLAUDE.md"]
        OUT["docs/features/ · docs/requirements/<br/>e2e/ · .run-logs/"]
    end

    P == "plugin marketplace" ==> S
    N == "npm install github:…" ==> K
    S --> CC(("Claude Code"))
    K --> CC
    CFG --> CC
    CC -- "writes" --> OUT
```

### Requirements

- **Node 20 or later**, npm, git, and the GitHub CLI `gh` (for pull requests).
- **Claude Code**: the conveyor starts its workers with `claude -p`.
- **Playwright** as the behavioural test runner. Tests live in `e2e/<slug>.spec.ts`, one test per `E2E-NN:` row.
  `playwright.config.ts` must write a JSON report to `process.env.VERIFY_PLAYWRIGHT_JSON` when it is set:

  ```ts
  const json = process.env.VERIFY_PLAYWRIGHT_JSON;
  export default defineConfig({
    reporter: json ? [["list"], ["json", { outputFile: json }]] : [["list"]],
    // …
  });
  ```

- **npm scripts named `typecheck`, `lint:new` and `build`.** The gate runs them by name. If you have no known baseline
  lint error, `"lint:new": "eslint ."` is fine.

### 1. Enable the plugin

Add the marketplace and enable the plugin in the repository's `.claude/settings.json`
([template](templates/settings.json)):

```json
{
  "model": "opus",
  "extraKnownMarketplaces": {
    "agents-assemble": {
      "source": { "source": "github", "repo": "keefhub/agents-assemble" }
    }
  },
  "enabledPlugins": {
    "agents-assemble@agents-assemble": true
  }
}
```

Everyone who opens the repository in Claude Code, cloud sessions included, gets the 19 skills, the 21 agents and the
guard hook. `"model": "opus"` puts the chat session, the orchestrator, on Opus.

To try it in one session without committing anything:

```
/plugin install agents-assemble --marketplace keefhub/agents-assemble
```

Plugin skills are namespaced. If another plugin has a skill of the same name, use the full form,
`/agents-assemble:ship-this`.

### 2. Install the package

```bash
npm install -D github:keefhub/agents-assemble
```

Then map the npm scripts the skills call onto the `aa` launcher:

```json
{
  "scripts": {
    "factory": "aa factory",
    "check:task": "aa check-task",
    "check:spec": "aa check-spec",
    "step:packet": "aa step-packet",
    "verify": "aa verify"
  }
}
```

The skills and the conveyor call these scripts by name (`npm run factory -- step …`), so keep the names exactly.

### 3. Add the repository's own files

Copy these from [templates/](templates/) and fill them in:

| File | From | What it holds |
| --- | --- | --- |
| `.claude/agents-assemble.json` | [template](templates/agents-assemble.json) | Branches and paths ([reference](#configuration-claudeagents-assemblejson)). Every field is optional. |
| `.claude/repo-profile.md` | [template](templates/repo-profile.md) | The repository's facts: commands, how the tests serve the app, layers, high-risk paths. The shared sections point to [docs/workflow-profile.md](docs/workflow-profile.md). |
| `.claude/check-task.local.sh` | [template](templates/check-task.local.sh) | Optional house rules for the gate ([reference](#the-repositorys-own-gate-rules)). |
| `CLAUDE.md` | [template](templates/CLAUDE.workflow.md) | Your own `## Layout`, `## Domain facts`, `## Invariants` and `## Conventions` (the skills cite them by name), then the pasted workflow sections. |
| `docs/features/OVERVIEW.md` | [template](templates/docs/features/OVERVIEW.md) | The product overview. The pipeline re-reads §1–3 before every feature. |
| `docs/factory/extension-points.md` | [template](templates/docs/factory/extension-points.md) | The app's extension points. The design stage adds a row for each one it creates. |
| `.gitignore` | — | Add `.run-logs/`. |

`## Domain facts` matters more than it looks. Every worker sizes its questions and decisions for the app it
describes, for example "an internal tool for five people". Without it, the workers have no scale to size for.

### 4. Ship a feature

```
/ship-this "let visitors filter blog posts by tag"
```

Answer the interview, then leave it. Follow the run in `.run-logs/<goal>/` or on the draft pull request. When it is
done you get one pull request with:

- a section per slice
- the `[auto]` decisions listed for audit
- the acceptance result and the thermos verdict

---

## Reference

### Skills

**Pipeline**

| Skill | What it does |
| --- | --- |
| `/ship-this` | One feature in plain words: a short interview, then hands-off to a reviewed pull request (the intent, stories, design, spec and build per slice, acceptance, thermos) |
| `/agentic-intent` | Interviews the owner once and writes the intent file: the goal, non-goals, hard constraints, an observable definition of done, pre-approved decisions |
| `/agentic-discover` | Splits a ready intent into right-sized slices and writes one vetted story per slice, with no questions |
| `/agentic-run` | Design, then spec and build of every slice in order on one branch, then acceptance, thermos and one pull request |
| `/agentic-accept` | Turns the intent's definition of done into Playwright acceptance tests and each hard constraint into a negative test |
| `/help-discover-this` | Interactive impact analysis and edge-case session for a plain-language requirement. Runs only when invoked by name |
| `/spec-this` | One story to `spec.md` and `impact.md`: a spec writer, two reviewers, one round |
| `/do-this` | Builds a spec on the conveyor, Step by Step, then completion |
| `/enhance-this-spec` | Re-reviews a spec that was edited by hand (up to two rounds) |

**Review**

| Skill | What it does |
| --- | --- |
| `/thermos` | Both branch audits in parallel, one verdict |
| `/thermo-nuclear-review` | Deep correctness, security and regression audit of a branch's diff against the repository's rules |
| `/thermo-nuclear-code-quality-review` | Strict maintainability audit: abstractions, file sprawl, branching, layering, design-system fit |

**General**

| Skill | What it does |
| --- | --- |
| `/bugfix` | Disciplined defect fixing: reproduce, find the cause, make the smallest fix, add a regression check |
| `/write-bug-report` | Turns a rough observation into a reproducible bug report |
| `/user-story-creator` | Turns a rough request into user stories with acceptance criteria |
| `/design-taste-frontend` | Designs new UI that does not look templated; has guides for [ecommerce](skills/design-taste-frontend/references/ecommerce.md) and [company](skills/design-taste-frontend/references/company.md) sites |
| `/redesign-existing-projects` | Upgrades existing UI without breaking it, using the same ecommerce and company guides |
| `/calm-ui-system` | Builds or audits signed-in app UI against one fixed set of components, flows and words; asks you for the colour scheme in a new project |

**Security engagement**

| Skill | What it does |
| --- | --- |
| `/pentest-this` | Drives an authorized penetration test through the already-connected ARTEX-CC (`artex`) MCP server: establishes engagement scope, runs the exploration loop, binds findings to evidence, generates the report; refuses to act outside `check_scope` |

**Archived**

`run-this`, the manual chat-session orchestrator for spec, build, push and the pull request, was phased out in
favour of the autonomous pipeline (`/agentic-run`, usually entered through `/ship-this`). It is not installed; kept
for reference in `archive/skills/run-this/`.

### Agents

| Agent | Model | Role |
| --- | --- | --- |
| `factory-orchestrator` | Opus | Runs one feature's setup, spec and build stages through the conveyor, and decides what is done about every failure |
| `pipeline-designer` | Opus | The one design of a goal: modules, boundaries, shared helpers, extension points |
| `pipeline-spec-writer` | Sonnet | Writes and revises `spec.md` and `impact.md` from a story |
| `spec-codebase-verifier` | Sonnet | Checks every claim a spec makes about the code against the repository |
| `spec-cold-reader` | Sonnet | Reads each Step as the implementer would and reports guesses and open decisions |
| `pipeline-test-author` | Sonnet | Writes a Step's failing tests before any code |
| `pipeline-implementer` | Sonnet | Makes the locked tests pass; fixes named findings |
| `pipeline-diagnoser` | Sonnet | A second pair of eyes the factory orchestrator may send: why a test fails; read-only |
| `pipeline-risk-reviewer` | Sonnet | Reviews a high-tier Step's diff before it is committed |
| `pipeline-feature-reviewer` | Sonnet | Reviews a whole slice once, at completion |
| `pipeline-decomposer` | Sonnet | Splits an intent into slices |
| `pipeline-story-author` | Sonnet | Writes one slice's story |
| `pipeline-story-reviewer` | Sonnet | Reviews all the stories against the intent |
| `design-reviewer` | Sonnet | Reviews the design against the intent, the stories and the code |
| `pipeline-acceptance-author` | Sonnet | Writes the acceptance tests |
| `pipeline-acceptance-reviewer` | Sonnet | Checks the acceptance tests are not vacuous |
| `thermo-nuclear-review-subagent` | Sonnet | The bugs and security audit |
| `thermo-nuclear-code-quality-review-subagent` | Sonnet | The maintainability audit |
| `pipeline-after-action-reviewer` | Sonnet | Reviews a finished run from its own records and suggests factory changes |
| `code-search` | Haiku | Read-only lookups: where X is, who calls Y |
| `pentest-reviewer-subagent` | Sonnet | Drives an authorized ARTEX-CC engagement against an in-scope target; acts on a live target, never outside `check_scope` |

A repository can override any agent with its own `.claude/agents/<name>.md`, and the conveyor prefers that file. It
must still name the model the station table sets ([src/factory/stations.ts](src/factory/stations.ts)), or the
dispatch is refused. Otherwise the conveyor passes the packaged agent to `claude -p` inline (`--agents`), so headless
workers run whether or not the plugin is enabled.

### Conveyor commands

`npm run factory -- <command>`. Every command prints human lines and ends with one machine line,
`FACTORY: <command> OK|FAIL|REFUSED|BLOCKED …`. The exit status is 0 for OK, 1 for FAIL, 2 for REFUSED and 3 for BLOCKED. The full contract,
command by command, is in [docs/factory/conveyor.md](docs/factory/conveyor.md).

| Command | What it does |
| --- | --- |
| `step <slug> <N> [--pr] [--no-push]` | One Step end to end: packet, tests, red, implement, gate, review if high tier, commit, push |
| `decide <slug> --why <file>` | Record what was decided about the last failure, and why; counts the decisions and the rulings (`--by chat`) |
| `send <station> <slug> <N> --brief <file>` | One worker with the orchestrator's own instructions |
| `revise <slug> --brief <report>` | The spec is wrong: the spec writer settles it, the spec is revised and committed, the Step restarts |
| `complete <slug> --verify` / `--finish` | The build, the slice's own e2e spec, the older specs it can break and the feature review; then the completion commit |
| `design <goal>` | The design stage: designer, lint, review, design tests, commit |
| `brief <slug>` | Where a run stands: steps done, the current step, the last gate, open stops, limits used |
| `check-tree <slug>` / `discard <slug> <N\|current\|completion>` | Is the tree clean apart from the factory's files? Throw away a Step's work by path |
| `affected <path>…` / `--slug <slug>` | The older e2e specs a change can break, and how each is reached |
| `stop <slug> <token>` | Record a stop (`stop.md`, an event, a draft pull request with `--pr`) |
| `decisions <slug>…` | The decisions that narrow what was asked |
| `thermos-fix <goal> <id> …` | Turn a thermos finding into a fix Step and run it |
| `review-run <goal>` | The after-action review of a finished run |
| `dispatch`, `red`, `gate`, `commit`, `close`, `log`, `design-lint`, `design-adds` | The pieces `step`, `complete` and `design` chain together |

The other scripts:

| Script | What it does | Last line |
| --- | --- | --- |
| `npm run check:task -- <slug> <step>` | The mechanical gate | `MECH: PASS\|FAIL`, `TIER: high\|low`, `ESCALATE: …` |
| `npm run check:spec -- <slug>` | The spec lint: shape, word budget, test rows, decisions, design, older tests | `SPEC-LINT: PASS\|FAIL` |
| `npm run step:packet -- <slug> <step>` | Writes the part of the spec a worker reads | `PACKET: <path> (…)` |
| `npm run -s verify -- <command>` | Runs a command, keeps the whole output in a log, prints a digest of at most 90 lines | The command's own exit status |

### Configuration: `.claude/agents-assemble.json`

Read by the conveyor, the gate (through the `aa` launcher) and the guard hook. Every field is optional:

| Field | Default | Used for |
| --- | --- | --- |
| `baseBranch` | `"develop"` | The base every pull request targets and the reviews diff against. The guard refuses a pull request to any other base |
| `protectedBranches` | `["develop", "main", "master"]` | No agent commits, pushes or opens a run on these |
| `screensDir` | `"src/app/"` | Where the app's existing screens live: a spec revision that newly touches one counts as a rule change, not a plan slip |
| `docFiles` | `["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"]` | Docs the orchestrator edits: a change is a gate warning, never a manifest failure |
| `localChecks` | `".claude/check-task.local.sh"` | The repository's own gate rules |
| `codeStructure` | `false`; `aa init` sets `true` for a Next.js app | The gate holds new code to [docs/code-structure.md](docs/code-structure.md) |
| `knownDirty` | `[]` | Files a tool rewrites on its own (for example `AGENTS.md` under `next dev`): ignored unless staged |

### Code structure: pages and backend

[docs/code-structure.md](docs/code-structure.md) says where code goes in a Next.js app, so workers can work out a
file's path instead of searching for it:

- **Pages:** a thin page in `app/`, its components in `features/<domain>/`, shared ones in `components/`
- **Backend:** controller (`app/**/route.ts`, `actions.ts`) → business (`<domain>.service.ts`) → data access
  (`<domain>.repository.ts`), the last two in `modules/<domain>/`

With `"codeStructure": true` the gate fails a Step whose new files or imports break it. Code that was there before is
left alone. To check a whole repository, run `npx aa check-structure`.

To turn it on in a repository set up earlier, add that field and copy the "Pages and backend code" line from
[templates/CLAUDE.workflow.md](templates/CLAUDE.workflow.md) into its `CLAUDE.md`.

### The repository's own gate rules

`.claude/check-task.local.sh` is a bash file the gate **sources** after its generic checks, so it runs in the gate's
shell with its helpers at hand:

```bash
# pass|fail|warn|skip <LABEL> <text>
# added_in '<path regex>'   -> the added lines of matching paths, as "path<TAB>text"
# "${changed[@]}" "${new_files[@]}" in_changed is_code is_test $slug $tmp $claude_changed
# high_paths+=("<path>")    -> named on the TIER-REASONS line for the feature review

# Example: no raw colour outside the token file.
colours="$(added_in '^src/' | awk -F'\t' '$1 != "src/styles/tokens.css"' | grep -E '#[0-9a-fA-F]{6}\b' || true)"
if [ -n "$colours" ]; then
  while IFS= read -r l; do fail COLOUR "raw colour in ${l%%$'\t'*}"; done <<< "$colours"
else
  pass COLOUR "no raw colour in added lines"
fi
```

A `fail` makes the verdict `MECH: FAIL`. A `warn` must be cleared or answered in the log. For a full real-world
example, see [examples/my-portfolio/check-task.local.sh](examples/my-portfolio/check-task.local.sh).

### The guard hook

The plugin wires [hooks/guard-bash.sh](hooks/guard-bash.sh) as a `PreToolUse` hook on Bash and on GitHub MCP writes.
It refuses, with the reason:

- `git add -A`, `git add .` and `git commit -a`: stage explicit paths
- `--no-verify`
- any force push
- commits on a protected branch, and pushes to one
- a pull request to any base other than `baseBranch`
- reading or editing `.env` files
- a long conveyor command run in the foreground or under `timeout`, where it would be killed mid-gate
- a build or test run that would race a running conveyor

It is a guard against slips by a model, not a security boundary.

### What the pipeline writes

| Path | Written by | Committed |
| --- | --- | --- |
| `docs/requirements/<goal>-intent.md` | `/agentic-intent` | yes |
| `docs/requirements/<goal>.md`, `<goal>-design.md` | `/agentic-discover`, the design stage | yes |
| `docs/requirements/<goal>-acceptance.md`, `<goal>-thermos.md` | `/agentic-accept`, `/agentic-run` | yes |
| `docs/features/<slug>/story.md` | `/agentic-discover`, `/help-discover-this` | yes |
| `docs/features/<slug>/spec.md`, `impact.md` | `/spec-this` | yes |
| `docs/features/<slug>/events.jsonl`, `log.md` | the conveyor | yes |
| `docs/factory/reviews/<goal>.md` | `factory review-run` | yes |
| `e2e/<slug>.spec.ts`, `e2e/<goal>-acceptance.spec.ts` | the test and acceptance authors | yes |
| `.run-logs/<slug>/` | the conveyor and its workers | no (git-ignored) |

---

## Upgrading and versions

Releases are git tags (`v1.0.0`, `v1.1.0`, …). Pushing a tag runs the [release workflow](.github/workflows/release.yml).
It checks that the tag matches the version in both `package.json` and `.claude-plugin/plugin.json`, runs every check,
and publishes a GitHub release.

To upgrade a repository:

```bash
npm install -D github:keefhub/agents-assemble#v1.1.0
```

Keep the plugin and the package on the same version. A newer conveyor with older skills, or the reverse, can disagree
on commands or stop tokens. The plugin updates through the marketplace; `/plugin` shows the installed version.

---

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `REFUSED protected-branch-<name>` | The run started on a protected branch. Create a feature branch (`git checkout -b feat/<slug>`), or change `protectedBranches` |
| `REFUSED agent-file-missing …` | Neither the repository nor the package has the agent. Reinstall the package; check that `node_modules/agents-assemble/agents/` exists |
| `REFUSED model-mismatch …` | A repository override names a different model from the station table. Fix its `model:` line |
| `FAIL NARROWS factory decisions printed nothing` | The spec lint could not start the conveyor. Run `npm install` so `tsx` is present |
| `SKIP LOCAL no .claude/check-task.local.sh` | Not an error: only the generic gate checks ran. Add the file to enforce house rules |
| The guard refuses `gh pr create` | The pull request's base is not `baseBranch`. Pass `--base <baseBranch>` |
| `/ship-this` is not found | The plugin is not enabled: check `enabledPlugins` in `.claude/settings.json`, then run `/plugin` |
| `REFUSED needs-a-decision` | The last failure of this step is undecided. The `NEXT:` line above it says whose turn it is and the `decide` command that records the answer; `.run-logs/<slug>/stop.md` says what went wrong |
| A run stopped and the session died | Run the same command again. It resumes from the commit trailers and `events.jsonl` |

---

## Developing agents-assemble

```bash
npm install
npm run typecheck      # tsc over src/ and test/
npm run check:plugin   # manifests, agent and skill front matter, cited paths and links
npm test               # 251 Playwright tests, Node only (no browser), about 4 minutes
npm run smoke          # pack, install in a fresh repository, run every script the skills call
```

The tests drive the real conveyor CLI against throwaway git repositories, with stub `claude`, `npx` and `gh`
binaries, so they need no API key and no network.
`AA_PARITY_REPO=<path> npx playwright test -g E2E-30` also checks that the gate and the conveyor read every spec of a
real repository the same way.

**CI** ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every pull request and every push to `main`:

```mermaid
flowchart LR
    PR(["pull request / push to main"]) --> S["<b>Static checks</b><br/>typecheck · bash -n<br/>ShellCheck · check:plugin"]
    PR --> T["<b>Conveyor tests</b><br/>239 Playwright tests<br/>(results kept on failure)"]
    PR --> M["<b>Consumer install</b><br/>Node 20 and 22<br/>npm run smoke"]
    TAG(["tag vX.Y.Z"]) --> REL["<b>Release</b><br/>versions match the tag · every check<br/>GitHub release"]
```

When you change the pipeline:

- **A new stop token** goes in [src/factory/stops.ts](src/factory/stops.ts) first. Tests check that
  [docs/factory/conveyor.md](docs/factory/conveyor.md) and [agents/factory-orchestrator.md](agents/factory-orchestrator.md)
  list exactly the same tokens.
- **A new station** goes in [src/factory/stations.ts](src/factory/stations.ts), with an agent file whose `model:`
  matches its tier.
- **A repository-specific rule** never goes in `src/`. It belongs in that repository's `check-task.local.sh` or
  profile.
- **The design docs** in [docs/factory/](docs/factory/) record why the factory is shaped the way it is. They are
  history; [docs/factory/conveyor.md](docs/factory/conveyor.md) is the current contract.

---

## Repository layout

```
.claude-plugin/      plugin.json and marketplace.json (this repository is its own marketplace)
skills/              the 19 skills
archive/skills/      retired skills, kept for reference (not shipped)
agents/              the 21 agents (the plugin's, and the conveyor's workers)
hooks/               hooks.json and guard-bash.sh
bin/aa.mjs           the launcher behind the npm scripts; reads .claude/agents-assemble.json
src/factory/         the conveyor CLI (TypeScript, run with tsx)
src/sh/              check-task.sh (the gate), check-spec.sh (the spec lint), step-packet.sh
src/structure/       the check of docs/code-structure.md
src/verify/          the run digest
src/playwright/      needs-server.ts, a helper for a consumer's playwright.config.ts
docs/                workflow-profile.md (the shared profile), code-structure.md (where code goes) and factory/ (contract and design docs)
templates/           what a repository copies in
blueprints/          init.mjs (`aa init`) and ci-cd/ (the GitHub Actions blueprint)
examples/            my-portfolio's config, gate rules and migration notes
scripts/             check-plugin.mjs and smoke-consumer.sh (CI helpers, not shipped)
test/                the conveyor's tests
```
