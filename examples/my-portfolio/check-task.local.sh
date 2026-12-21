# my-portfolio's own checks for the agents-assemble mechanical gate (check:task). Sourced by the gate after its generic
# checks; see agents-assemble templates/check-task.local.sh for what is at hand. Copy this file to
# .claude/check-task.local.sh in my-portfolio when it moves onto agents-assemble.
# shellcheck shell=bash

# ---- forbidden imports ------------------------------------------------------------------------
forbidden='["'"'"'](@supabase/[^"'"'"']*|clsx|tailwind-merge|class-variance-authority|date-fns|dayjs|moment|luxon|prisma|@prisma/client|kysely|typeorm|jest|vitest|cypress)["'"'"']'
fi_hits="$(added_in '\\.(ts|tsx|js|jsx|mjs|cjs)$' | grep -E "(from|import|require)[^\"']*(\\(|[[:space:]])?$forbidden" || true)"
if [ -n "$fi_hits" ]; then
  while IFS= read -r l; do fail IMPORTS "forbidden import in ${l%%$'\t'*}: $(echo "${l#*$'\t'}" | sed 's/^[[:space:]]*//' | cut -c1-100)"; done <<< "$fi_hits"
else
  pass IMPORTS "no forbidden import in added lines"
fi

# ---- raw colours ------------------------------------------------------------------------------
colours="$(added_in '^src/app/' | awk -F'\t' '$1 != "src/app/globals.css"' | grep -E '(^|[^A-Za-z0-9_&-])#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})($|[^A-Za-z0-9_-])|(^|[^A-Za-z0-9_])(rgb|rgba|hsl|hsla|oklch)\(' || true)"
if [ -n "$colours" ]; then
  while IFS= read -r l; do fail COLOUR "raw colour in ${l%%$'\t'*}: $(echo "${l#*$'\t'}" | sed 's/^[[:space:]]*//' | cut -c1-100)"; done <<< "$colours"
else
  pass COLOUR "no raw colour in added lines of src/app/** (globals.css is where tokens are defined)"
fi

# ---- server pieces, theming and the blog barrel ---------------------------------------------
# Server Actions are allowed only in src/app/bright-warm-greenhouse/actions.ts; API routes only under
# src/app/api/auth/ and src/app/api/admin/; middleware and proxy files are not allowed.
us_bad=0
while IFS= read -r l; do
  [ -n "$l" ] || continue
  [ "${l%%$'\t'*}" = src/app/bright-warm-greenhouse/actions.ts ] && continue
  fail STATIC "\"use server\" in ${l%%$'\t'*}: Server Actions are allowed only in src/app/bright-warm-greenhouse/actions.ts"; us_bad=1
done < <(added_in '\.(ts|tsx|js|jsx|mjs|cjs)$' | grep -E $'\t'"[[:space:]]*[\"']use server[\"']" || true)
for p in "${new_files[@]}"; do
  case "$p" in
    src/app/api/auth/*|src/app/api/admin/*) ;;
    src/app/api/*|src/middleware.ts|src/proxy.ts|middleware.ts|proxy.ts) fail STATIC "new $p: API routes are allowed only under src/app/api/auth/ and src/app/api/admin/ and middleware and proxy files are not allowed"; us_bad=1 ;;
  esac
done
[ "$us_bad" -eq 0 ] && pass STATIC "no server action outside its one file, no API route outside src/app/api/auth/ and src/app/api/admin/, no middleware or proxy added"

dark="$(added_in '^src/' | grep -E '(^|[^A-Za-z0-9_-])dark:[a-z]' || true)"
if [ -n "$dark" ]; then
  while IFS= read -r l; do fail THEME "Tailwind dark: variant in ${l%%$'\t'*}: theme with the CSS tokens under [data-theme=\"dark\"]"; done <<< "$dark"
else
  pass THEME "no Tailwind dark: variant in added lines"
fi

barrel_bad=0
for p in "${changed[@]}"; do
  [ -f "$p" ] || continue
  [[ "$p" == src/* ]] || continue
  is_code "$p" || continue
  if grep -qE '^[[:space:]]*["'"'"']use client["'"'"']' "$p" && grep -qE 'from ["'"'"']@/lib/blog(/index)?["'"'"']|from ["'"'"']@/lib/blog/(posts|markdown|rss)["'"'"']' "$p"; then
    fail BARREL "$p is a client component that imports the blog barrel or a server-only blog module: import types from @/lib/blog/types only"; barrel_bad=1
  fi
done
[ "$barrel_bad" -eq 0 ] && pass BARREL "no client component imports the blog barrel"


# ---- warnings ---------------------------------------------------------------------------------
w2="$(added_in '^src/app/components/' | grep -E 'toLocale(Date|Time)?String\(|new Intl\.DateTimeFormat\(' || true)"
if [ -n "$w2" ]; then
  while IFS= read -r l; do warn DATE "local date formatting in ${l%%$'\t'*}: use formatDate() from @/lib/blog/types (timeZone UTC)"; done <<< "$w2"
fi
hard="$(added_in '^src/' | grep -E 'https://thegoldenpothos\.dev' | grep -v '^src/lib/site.ts' || true)"
if [ -n "$hard" ]; then
  while IFS= read -r l; do warn ORIGIN "hard-coded site origin in ${l%%$'\t'*}: build absolute URLs with absoluteUrl()"; done <<< "$hard"
fi
w4="$(added_in '\\.(ts|tsx|css)$' | grep -E '\[[0-9.]+(px|rem|em|vh|vw|%)\]' || true)"
if [ -n "$w4" ]; then
  while IFS= read -r l; do warn TAILWIND "arbitrary size in ${l%%$'\t'*}: $(echo "${l#*$'\t'}" | grep -oE '\[[0-9.]+(px|rem|em|vh|vw|%)\]' | head -n1) (use a token from globals.css)"; done <<< "$w4"
fi

for p in "${new_files[@]}"; do
  if [[ "$p" == src/app/components/* && "$p" == *.tsx ]]; then
    stem="${p##*/}"; stem="${stem%%.*}"
    if [ -f Reference.md ] && ! grep -qiF -- "$stem" Reference.md; then
      warn DOC-DESIGN "new component $p: its name is not in Reference.md"
    fi
  fi
  case "$p" in
    src/app/page.tsx|src/app/*/page.tsx|src/app/*/route.ts|src/app/route.ts|src/app/*/*/route.ts|src/app/*/*/page.tsx)
      [ "$claude_changed" -eq 1 ] || warn DOC-CLAUDE "new $p with no CLAUDE.md change (§ Routes)" ;;
  esac
  if [[ "$p" =~ ^(src/lib)/([^/]+)/ ]]; then
    d="${BASH_REMATCH[1]}/${BASH_REMATCH[2]}/"
    if [ -z "$(git ls-files -- "$d" | head -n1)" ] && [ "$claude_changed" -eq 0 ] && [ ! -e "$tmp/seen-$(echo "$d" | tr / _)" ]; then
      : > "$tmp/seen-$(echo "$d" | tr / _)"
      warn DOC-CLAUDE "new module directory $d with no CLAUDE.md change (§ Routes or Reference.md)"
    fi
  fi
done


# ---- sensitive paths, named for the feature review -----------------------------------------
for p in "${changed[@]}"; do
  case "$p" in
    src/lib/*|src/app/layout.tsx|src/app/rss.xml/*|src/app/sitemap.ts|src/app/robots.ts|src/app/blog/*|scripts/*|next.config.ts|vercel.json|playwright.config.ts)
      high_paths+=("$p") ;;
  esac
done
