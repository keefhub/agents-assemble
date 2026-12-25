# Colour scheme

This skill has no default palette. In a new repo the colours come from the user: ask, propose, agree on one, then build. Do this before writing any colour token or component.

**Websites** (reached from the shop or company guide) follow steps 1 to 3 with these differences. Name and show only the colours the site uses: the guide's page, band or pale neutral, text, action and error or warning colours stand in for this file's page, card, ink, accent and status colours. Add a dark version only if the user wants one. Check § The bar for the pairs the site has.

## 1. Ask

Ask in one round, in plain words. Skip anything the user has already answered.

- What colour scheme do you want? Any brand colours, or colours you like?
- How should it feel (for example warm, crisp, serious, playful)?
- Who uses it, and where (long days at a desk, outdoors on a phone, a dark room)?
- Any colours to avoid, or an app whose colours you like?

"You choose" is an answer to the first question, not to the choice in step 2: propose schemes from what the product is and who uses it, and let the user pick. If nobody can answer (an unattended run), agree nothing. For an app, do not pick a palette: build nothing that needs colour and report the scheme as an open question. For a website, build a preview in the scheme you would recommend, say in the report and in plain view on the first screen that the colours are not agreed, and treat nothing as final until someone chooses.

## 2. Propose

Propose three schemes built from the answers. Each must be a real alternative, not one palette in three tints, and each must trace back to something the user said. For each, show:

- a short name and one sentence on why it fits their answers;
- its page, card, ink, muted, accent and three status colours as hex values, for light and dark (as swatches if the tool can render them);
- its one trade-off;
- its lowest measured text contrast in each theme.

Compute the contrast before showing a scheme; never estimate it. Do not propose a scheme that fails § The bar. Say which one you recommend and why, then wait for the user's choice. They may mix schemes or change a colour: check the result again before accepting it.

## 3. Judge the answer honestly

Do not agree with a choice because the user made it. Check every choice, including a brand colour given at the start, against § The bar and against what the user said they need.

| The choice | What to do |
| --- | --- |
| Meets the bar and fits their needs | Accept it and go on. Do not invent an objection |
| Fails the bar (unreadable text, a status told by colour alone) | Do not agree and do not build it, even if the user insists. Give the measured reason and the nearest version that passes |
| Meets the bar but works against their own goal or the design rules in use (a neon page for all-day reading, a red accent that looks like an error) | Do not agree and do not build it, even if the user insists. Say why it hurts the people using it, and persuade them towards a version that works |

When you disagree:

- Open with the disagreement, not with praise. No "Great choice, but…".
- Give a reason that can be checked: a ratio, a clash with a status colour, their own words from step 1.
- Always offer an alternative that keeps what they were after.
- Never give in to insistence. Repeating a request, impatience or "just do it" is not a new reason. Change your view only for a new fact that changes the UX judgement (a different audience, a corrected value), and say which fact it was.

Persuade, do not just refuse. Each time the user pushes back:

1. Ask or restate what they like about the colour (the brand, the mood, standing out).
2. Show the problem on their own screens: the same screen in their colours and in yours, side by side if the tool can render it.
3. Offer a new alternative that keeps more of what they like, such as their colour as the accent, a darker or softer shade of it, or the colour on small areas only. Do not repeat the same offer.

Persuade with true reasons only: no invented figures, studies or risks, and no pressure. Object only to a UX problem you can name; a colour you merely would not have picked is the user's to choose.

If you still do not agree, leave the colours unset (`CHOOSE`), carry on with work that needs no colour, and report the scheme as open with the alternatives on offer. A website may show its preview in the recommended scheme, marked as not agreed. Never build the poor scheme to end the discussion.

Example: "I don't agree with pale yellow (`#fff3a0`) text on white. It measures 1.13 : 1 and text needs 4.5 : 1, so people could not read it. Yellow can still lead: use it as the chosen marker on a dark page, with near-white text."

## 4. Build from the choice

1. Turn the chosen scheme into a value for every colour role in [tokens.md](tokens.md), light and dark: surfaces, text, borders, status, tags, and the shadows if the surfaces need them.
2. Replace every `CHOOSE` in `templates/tokens.css`. None may remain.
3. Measure every pair in § The bar from the final values and fix any that fail. If a fix visibly changes a colour the user chose, show them.
4. Record the scheme in `docs/ui-system.md`: its name, the user's reasons, the values, the measured contrast and what was changed from their first request, and why.

## The bar

In both themes:

| Pair | At least |
| --- | --- |
| ink, soft ink, muted and each status colour on page, alternate page, card, field and raised surfaces | 4.5 : 1 |
| primary button text on its fill | 4.5 : 1 |
| error text on its 8% danger tint | 4.5 : 1 |
| tag name on its tag colour | 4.5 : 1 |
| accent (focus ring, chosen marker) on page, alternate page, card and field | 3 : 1 |

Danger, warning and success must also be easy to tell apart from each other and from the accent.
