# Moving my-portfolio onto agents-assemble

my-portfolio is where the workflow was built. Once its running job is finished, it can drop its own copy and use this
repository instead. Do it on a feature branch, in one pull request into `develop`.

## Add

1. `package.json`:
   - devDependency `"agents-assemble": "github:keefhub/agents-assemble#<tag or commit>"` (and an entry in
     `docs/approved-dependencies.json`: the owner's approval is the reason for this change).
   - scripts, replacing the old ones:
     ```json
     "factory": "aa factory",
     "check:task": "aa check-task",
     "check:spec": "aa check-spec",
     "step:packet": "aa step-packet",
     "verify": "aa verify"
     ```
     `typecheck`, `lint:new`, `build`, `test:e2e` stay as they are.
2. `.claude/agents-assemble.json`: copy [agents-assemble.json](agents-assemble.json).
3. `.claude/check-task.local.sh`: copy [check-task.local.sh](check-task.local.sh) — the portfolio's own gate rules (raw
   colours, Server Actions and API route placement, `dark:` variants, the blog barrel, forbidden imports, date and
   origin warnings, sensitive paths), cut out of the old `scripts/check-task.sh`.
4. `.claude/settings.json`: add `extraKnownMarketplaces` and `enabledPlugins` from
   [templates/settings.json](../../templates/settings.json), and remove the two `PreToolUse` hooks that run
   `scripts/guard-bash.sh` (the plugin's hook replaces them). Keep `"model": "opus"`.
5. `.claude/repo-profile.md`: keep the portfolio facts (Branches, Verification commands, Behavioral gate, Feature docs,
   Layers, Known-dirty paths, the high-risk paths of Gate risk tiers) and replace the shared sections (Models, Model
   roles and escalation, Phases, the generic parts of Feature docs and Gate risk tiers) with the pointers in
   [templates/repo-profile.md](../../templates/repo-profile.md). Add `## Environment`: `.next/types` present, else
   `npx next typegen`.
6. `playwright.config.ts`: import `needsServer` from `agents-assemble/src/playwright/needs-server` (or keep the local
   copy; only the `e2e/<goal>-design.spec.ts` rule still matters once the factory specs leave).

## Remove

- `.claude/skills/` (all 18) and `.claude/agents/` (all 19) — they come from the plugin. A repository may keep one of
  its own `.claude/agents/<name>.md` to override a packaged agent; the conveyor prefers it.
- `scripts/factory/`, `scripts/verify/`, `scripts/check-task.sh`, `scripts/check-spec.sh`, `scripts/step-packet.sh`,
  `scripts/guard-bash.sh` (and `scripts/needs-server.ts` if step 6 imports the packaged one).
- `e2e/factory-*.spec.ts` and `e2e/support/factory-fixtures.ts` — they now run in agents-assemble (`npm test`).
- `docs/factory/*.md` except `extension-points.md` and `reviews/` (the portfolio's own records); the design docs now
  live in agents-assemble `docs/factory/`.

## Update

- `CLAUDE.md`: the `npm run factory` line and the "Which skill to use" / pipeline sections point at
  `node_modules/agents-assemble/docs/factory/…` instead of `docs/factory/…`
  ([templates/CLAUDE.workflow.md](../../templates/CLAUDE.workflow.md) has the shared wording).
- `e2e/repo-policy.spec.ts`: any rule that reads the removed files.

## Check

`npm run typecheck`, `npm run lint:new`, `npm run build`, `npm run check:spec -- <a recent slug>` (expect
`SPEC-LINT: PASS`), and `npm run factory -- brief <a recent slug>`.
