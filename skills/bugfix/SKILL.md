---
name: bugfix
description: "Disciplined maintenance workflow for defects, regressions, errors, and broken existing functionality in this codebase. Use when: fixing a bug, diagnosing an error or stack trace, investigating unexpected behavior, chasing a regression, or triaging a broken feature. Does not run brainstorming, user-story creation, or architecture/feature planning — escalates to those explicitly instead of absorbing their scope."
---

# Bugfix Skill

## Purpose

`/bugfix` handles defects in the existing codebase of this repository (what it is, its stack and how it is hosted are in `CLAUDE.md` and `.claude/repo-profile.md`). It covers errors, regressions, broken functionality, and incorrect output. It behaves as a careful maintenance engineer making the smallest defensible change — not as a feature builder. It never silently invokes brainstorming, `user-story-creator`, or open-ended architecture/implementation planning.

## When to Use

Use for: exceptions, stack traces, hydration errors, wrong output, broken flows, regressions since a recent change, intermittent failures. Typical areas are listed in `.claude/repo-profile.md` § Bugfix, when it has one.

Do not use for: new features, new user journeys, product-requirement changes, or "fixes" that actually change accepted business rules — see **Routing Rule** below.

## Required Input

Extract from the user's report, or ask for what's missing (see Clarification Rule):
- Observed behavior vs. expected behavior
- Reproduction steps
- Exact error / stack trace / console output / screenshot / failing command, if available
- Environment or data conditions (route, viewport size, light/dark theme, browser, dev server vs. static build vs. deployed site) when relevant
- Deterministic or intermittent
- Severity / user impact, if known

## Clarification Rule

Ask only when the bug cannot be reproduced or bounded from what's given. If there's enough to investigate, investigate. If the report is ambiguous, state the assumption explicitly and get confirmation before a broad or risky change — don't block on things you can verify yourself by reading code.

## Workflow

### 1. Intake and classification

Classify the report against **Required Input** above. Note anything missing.

### 2. Read-only investigation and reproduction (before touching any file)

Read project context first, scoped to the affected area — don't summarize the whole repo:

- `Reference.md` is the authoritative agent reference for this project. Read only the matching section(s) rather than the whole file: **Architecture** / **Data Flow** for cross-component bugs, **Frontend / UI** (component tree, navigation flow, user interactions) for UI defects, **State & Data** for state, `localStorage`, or data-model issues, **CSS / Styling Architecture** for token, utility-class, or animation problems, **Accessibility Features**, **Deployment** for build/export/hosting failures, and **Known Limitations** — check this last one before treating anything as a defect.
- Check `README.md`, `requirement/` (feature requirements, e.g. the blog requirements), and `spec/` (design/UX specs) when the bug is about intended behavior rather than a crash.
- Orient with `git status --short && git log --oneline -10`, and skim recent commits touching the suspect files.

Then:
- Locate entry points and trace the render/data chain to the suspected fault, using the layout `CLAUDE.md` and `Reference.md` describe.
- Run the supplied reproduction command or documented steps as-is, without editing source first.
- **Shell hazard:** on Windows shells, search patterns containing `/`, `=`, or quote characters can silently return zero matches. A clean "no matches" during investigation is not proof of absence — rephrase the pattern before concluding a string doesn't exist.
- **Reproduce at the right layer:** a dev server often does not exercise the production build. If the symptom involves routing, generated pages, assets, or only appears on the deployed site, reproduce against the production build (`npm run build`, then the repository's start command).

Keep the brief short for a low-risk single-file fix.

**Stop after the brief and ask for approval before editing** when the fix is multi-file, or touches a high-risk path: build and hosting config, the root layout, the design tokens, anything that changes published URLs, and every path `.claude/repo-profile.md` § Bugfix (or `CLAUDE.md` § Invariants) names as high-risk.

### 4. Regression test design

Use the repository's own test runner (`.claude/repo-profile.md` § Verification commands) — don't add another without asking. "Test-first" means the strongest feasible deterministic check, in priority order:
1. A minimal reproduction that fails before the fix for the correct reason — a test in the repository's runner, a script against the pure logic, a `npm run build` failure, or a `npm run typecheck` error. Confirm it fails first.
2. If no scriptable repro is practical (true for most animation, layout, scrollspy, and theme bugs), a precise manual verification procedure written down before the fix — exact route, viewport, theme, and steps, with expected vs. actual — then re-run after.

State which one you're using and why.

### 5. Minimal fix

- Smallest defensible patch. Preserve public contracts, data shape, and existing conventions unless the bug requires a documented change.
- No unrelated refactors, renames, reformatting, dependency upgrades, or architecture changes.
- Don't modify `package-lock.json` unless truly required — explain why if you do.
- Don't add dependencies unless essential — ask first.
- Never break an invariant in `CLAUDE.md` § Invariants (or § Never violate).
- Follow existing conventions (`CLAUDE.md` § Conventions, `Reference.md`).
- Fix colors through the existing design tokens — never hard-code a value that only works in one theme. Verify every theme the site has.

### 6. Verification

Run the narrowest checks first, then what's practical repo-wide:
- Original reproduction command/scenario — confirm it no longer fails
- The regression check from step 4
- `npx tsc --noEmit`
- `npm run lint`
- `npm run build` — the build *is* the static export, so run it for any change that could affect routing, data loading, or the blog pipeline
- Check the fix in both light and dark theme, and at mobile plus desktop widths, whenever the change is user-visible
- No end-to-end/integration suite exists — skip and say so

Don't claim the bug is fixed unless the original failure no longer reproduces or the approved manual procedure passes. If a check can't run, state which one, why, what was verified instead, and remaining risk.

### 7. Handoff summary

End every run with exactly this structure:

```
# Bugfix Summary
- **Status:** Fixed | Not fixed | Blocked | Needs clarification
- **Bug:** <one-sentence description>
- **Root cause:** <evidence-backed explanation, or "not confirmed">
- **Changed files:** <file list and one-line purpose per file>
- **Regression coverage:** <check added/updated, or why not feasible>
- **Verification:** <commands run and results>
- **Behavior preserved:** <key non-regression constraints>
- **Remaining risk / follow-up:** <explicit risks, monitoring, or next steps>
- **No unrelated changes:** Yes | No, with explanation
```

## Implementation Constraints (always)

- No unrequested commits, branches, pushes, PRs, or deploys. Never deploy — deployment is the user's call.
- No `git add -A` / `git add .` / `git commit -a` — stage explicit paths.
- Don't commit build output as part of a fix.
- Treat build/export config, hosting config, and anything that changes published URLs as high-risk: ask before changing them.

## Routing Rule

This skill never invokes brainstorming, `user-story-creator`, or broad architecture/implementation planning by default. Escalate to that workflow instead — stopping and stating exactly why — only if investigation shows:

- The behavior is intentional and the requested outcome is genuinely new functionality;
- The fix needs a new section, page, or content type, a change to the site's information architecture, or a cross-cutting change such as moving off static export;
- The requested "fix" is really a design or content decision (copy, visual direction, which projects or certifications appear) rather than a defect — those belong to `user-story-creator`, `design-taste-frontend`, or `redesign-existing-projects`;
- The symptom is already documented under `Reference.md` §Known Limitations, meaning it is accepted behavior rather than a bug.
