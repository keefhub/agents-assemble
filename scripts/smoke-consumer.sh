#!/usr/bin/env bash
# Installs agents-assemble the way a consuming repository does (from a packed tarball, so only the published files
# are there and tsx is installed beside the package) and runs each npm script the skills call.
# usage: bash scripts/smoke-consumer.sh            exits non-zero on the first failure
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

step() { printf '\n== %s\n' "$1"; }
expect_line() { # <output> <regex> <what>
  if ! grep -qE "$2" <<< "$1"; then
    echo "$1"
    echo "smoke: FAIL $3 (no line matching /$2/)"
    exit 1
  fi
  echo "ok: $3"
}

step "pack"
(cd "$root" && npm pack --silent --pack-destination "$work" > /dev/null)
tarball="$(ls "$work"/agents-assemble-*.tgz)"
echo "$tarball"
listing="$(tar tzf "$tarball")"
for f in bin/aa.mjs src/factory/cli.ts src/sh/check-task.sh hooks/guard-bash.sh agents/factory-orchestrator.md skills/ship-this/SKILL.md docs/workflow-profile.md templates/repo-profile.md blueprints/init.mjs blueprints/ci-cd/init.mjs blueprints/ci-cd/stacks.mjs blueprints/ci-cd/databases.mjs blueprints/ci-cd/github-setup.mjs blueprints/ci-cd/templates/cicd.yml; do
  grep -qx "package/$f" <<< "$listing" || { echo "smoke: FAIL the package lacks $f"; exit 1; }
done
if grep -qE '^package/(test|examples|node_modules)/' <<< "$listing"; then echo "smoke: FAIL the package ships test/, examples/ or node_modules/"; exit 1; fi
echo "ok: the package holds what consumers need and no tests"

step "a consuming repository"
repo="$work/consumer"
mkdir -p "$repo/docs/features/demo" "$repo/.claude"
cd "$repo"
git init -q -b work
git config user.email smoke@example.test
git config user.name "Smoke Test"
cat > package.json << 'JSON'
{
  "name": "consumer",
  "private": true,
  "scripts": {
    "factory": "aa factory",
    "check:task": "aa check-task",
    "check:spec": "aa check-spec",
    "step:packet": "aa step-packet",
    "verify": "aa verify",
    "typecheck": "node -e 0",
    "lint:new": "node -e 0",
    "build": "node -e 0"
  }
}
JSON
cp "$root/templates/agents-assemble.json" .claude/agents-assemble.json
printf '.run-logs/\nnode_modules/\n' > .gitignore
cat > docs/features/demo/spec.md << 'SPEC'
# Demo — Feature Specification

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| The page greets the visitor | E2E-01 |

## 2. Decisions

- D1 — The greeting reads Hello. [auto]

## 3. Contract

- `src/greet.ts` exports `greet()`, which returns "Hello".

## 4. Test rows

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | The page greets the visitor | e2e | the home page | open it | the heading reads Hello |

## 8. Steps

### Step 1 — the greeting

- **Tests:** E2E-01
- **Depends on:** none
- **Files:**
  - add `src/greet.ts`
  - add `e2e/demo.spec.ts`
- **Risk:** low — one new module
- **Verify:**
  - `npx playwright test e2e/demo.spec.ts -g "E2E-01"` → 1 passed
- **Stop-if:** none
SPEC
npm install --silent --no-audit --no-fund -D "$tarball"
git add package.json package-lock.json .gitignore .claude docs
git commit -q -m "consumer"

step "aa root"
out="$(npx --no-install aa root)"
expect_line "$out" "node_modules/agents-assemble$" "aa resolves the installed package"

step "aa init"
out="$(npx --no-install aa init --production main --dry-run)"
expect_line "$out" "^This is the plan; nothing was written" "aa init plans from the installed package"

step "check:spec"
out="$(npm run -s check:spec -- demo 2>&1 || true)"
expect_line "$out" "^PASS SHAPE " "the spec lint reads a five-part spec"
expect_line "$out" "^PASS NARROWS " "the spec lint reaches the conveyor through tsx"
expect_line "$out" "^SPEC-LINT: PASS" "the spec passes the lint"

step "step:packet"
out="$(npm run -s step:packet -- demo 1)"
expect_line "$out" "^PACKET: \.run-logs/demo/step-1\.md" "a step packet is written"

step "factory brief"
out="$(npm run -s factory -- brief demo)"
expect_line "$out" "^FACTORY: brief OK 0/1 steps done" "the conveyor reads the plan"

step "verify"
out="$(npm run -s verify -- echo smoke)"
expect_line "$out" "^EXIT +0" "verify runs a command and prints its digest"

step "check:task with the repository's own checks"
mkdir -p src
echo 'export const greet = (): string => "Hello";' > src/greet.ts
printf 'pass HOUSE "repository checks sourced"\n' > .claude/check-task.local.sh
out="$(CHECK_SKIP_RUN=1 npm run -s check:task -- demo 1 2>&1 || true)"
expect_line "$out" "^PASS HOUSE repository checks sourced$" "the gate sources .claude/check-task.local.sh"
expect_line "$out" "^MECH: " "the gate gives a verdict"

printf '\nsmoke: OK\n'
