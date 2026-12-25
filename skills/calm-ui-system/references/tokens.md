# Tokens

Every colour, size and state is a token. Components read tokens and never hold raw values. Dark mode overrides the same tokens under one selector; components never carry their own dark rules.

## Colour roles

In an existing repo, map the repo's own colours onto these roles and keep them. Add only the roles it lacks (usually the three status colours). In a new repo there are no default colours: ask the user and agree on a scheme first ([colour-scheme.md](colour-scheme.md)), then give every role below a light and a dark value from it. Whatever the scheme, keep surfaces quiet and colour for meaning.

| Role | Token | Used for |
| --- | --- | --- |
| Page | `--background` | page behind everything |
| Page, alternate | `--background-alt` | lane tints, strips |
| Card | `--surface` | cards, windows |
| Field | `--surface-alt` | inputs, secondary buttons |
| Raised | `--surface-elevated` | menus, popovers |
| Ink | `--foreground` | body text, primary button fill |
| Ink, soft | `--foreground-soft` | secondary text |
| Muted | `--muted` | meta lines, help, quiet buttons |
| Muted, soft | `--muted-soft` | placeholders, disabled (never for text that must be read) |
| Marker | `--accent-primary` | chosen marker, focus ring, Medium priority dot. Never a fill behind text unless that pair is measured at 4.5 : 1 |
| Border | `--border` | quiet dividers, add-row dash |
| Border, strong | `--border-strong` | cards, fields |
| Danger | `--status-danger` | Overdue, failed, every error, Urgent |
| Warning | `--status-warning` | Due today, due soon, coming up, High |
| Success | `--status-success` | In progress, active |
| Tag 1–8 | `--tag-1` … `--tag-8` | user-chosen tag colours (with the tag's name always shown) |

Shadows: `--shadow-sm` (`0 1px 2px` at 4% / 20%), `--shadow-md` (`0 4px 16px` at 6% / 30%), `--shadow-lg` (`0 12px 40px` at 8% / 40%). A card has no shadow at rest; it gains `--shadow-md` on hover only.

Contrast every scheme must reach, and how to check it: [colour-scheme.md](colour-scheme.md) § The bar.

**The status colours are the only new colours this system needs.** Each reaches 4.5 : 1 or more on `--surface` and `--background` in its theme. If you change the surface colours, recheck all three and darken (light theme) or lighten (dark theme) until they pass.

**Primary buttons are ink** (`--foreground` fill, `--background` text), not the accent, because white on a light accent fails contrast. If the chosen scheme calls for coloured buttons, pick a fill that reaches 4.5 : 1 with its text first.

## Type scale

System sans by default (`ui-sans-serif, system-ui, sans-serif`). An existing repo keeps its font.

| Use | Size | Weight | Extra |
| --- | --- | --- | --- |
| Page title (`h2`, one per screen) | 26 px / 1.625 rem | 650 | letter-spacing −0.022em, `text-wrap: balance` |
| Card or window title (`h3`) | 17 px / 1.0625 rem | 600 | letter-spacing −0.012em |
| Area title (`h4`) | 15 px / 0.9375 rem | 600 | |
| Status label | 13–15 px | 700 | status colour and icon |
| Field label | 15 px | 500 | |
| Field input | 16 px | 400 | 16 px stops phones zooming on focus |
| Body | 16 px | 400 | line-height 1.55, `text-wrap: pretty` |
| Meta, counts | 13–14 px | 400 | `font-variant-numeric: tabular-nums` |
| Money figures | 17–26 px | 650 | tabular numbers |

## Weight ladder

Weight carries meaning, so keep to this ladder:

| Weight | Only for |
| --- | --- |
| 700 | status labels and their count pills. Nothing else |
| 650 | page titles, money figures (totals, prices) |
| 600 | card, area and window titles, column names, error messages, primary button text |
| 500 | button text, field labels |
| 400 | body, item titles in lists, meta lines, notes |

## Shape and spacing

- Radius: `--radius-md` 0.5 rem for fields and buttons; cards and windows 14 px; pills 999 px.
- Touch target: every control at least 44 × 44 px.
- Spacing steps: 4, 8, 12, 16, 24, 32 px. Stack gap inside a card 12–16 px; between page areas 24–32 px.
- Window widths: 36 rem (short forms), 62 rem (long forms, notes, list entries). Bottom sheet below 640 px, 92 dvh tall at most.
- Top bar: 64 px tall, sticky, frosted (`backdrop-filter: blur(16px)` over a translucent surface).

## Interaction layer

Defined once, at zero specificity (`:where(...)`), scoped to the app shell, so any component rule still wins:

- **Hover:** a 6% ink wash laid over whatever fill the control has (`background-image: linear-gradient(color-mix(in srgb, var(--foreground) 6%, transparent), …)`), so it works on every button kind without per-kind rules.
- **Press:** `transform: translateY(1px)`.
- **Focus:** `outline: 2px solid var(--accent-primary); outline-offset: 2px` on `:focus-visible` only.
- **Disabled:** no hover or press; `cursor: not-allowed`; text stays readable.

Colours switch instantly with the theme. Do not transition `color` or `background-color` on the app shell: tests and screenshots that read colour just after a toggle would see a half-way value, and fades read as lag.

Respect `prefers-reduced-motion`: cut animation and transition durations to near zero.

## Where the tokens live

- One global stylesheet holds both theme blocks and the interaction layer (`templates/tokens.css`).
- If the app shares a stylesheet with a public site, scope the app's tokens to the app root (the reference used `html:has([data-admin-root])`) so the public site is untouched.
- Tailwind: expose tokens through the theme (`@theme inline { --color-background: var(--background); … }`) and style with them; never use `dark:` variants.
