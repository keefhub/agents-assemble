# This repository's own checks for the agents-assemble mechanical gate (`npm run check:task`).
# Sourced by the gate, in its shell, after the generic checks and before the verdict. At hand:
#   pass <LABEL> <text>   fail <LABEL> <text>   warn <LABEL> <text>   skip <LABEL> <text>
#   added_in '<path regex>'      the added lines of matching paths, as "path<TAB>text"
#   in_changed <path>, is_code <path>, is_test <path>
#   "${changed[@]}"  every changed path        "${new_files[@]}"  the new ones
#   high_paths+=("<path>")       name a sensitive path on the TIER-REASONS line (the tier does not change)
#   $slug, $tmp, $claude_changed (1 when CLAUDE.md changed)
# A fail makes MECH: FAIL; a warn must be cleared or answered in the log.
# shellcheck shell=bash

# Example: no raw colour outside the token file.
# colours="$(added_in '^src/' | awk -F'\t' '$1 != "src/styles/tokens.css"' | grep -E '#[0-9a-fA-F]{6}\b' || true)"
# if [ -n "$colours" ]; then
#   while IFS= read -r l; do fail COLOUR "raw colour in ${l%%$'\t'*}"; done <<< "$colours"
# else
#   pass COLOUR "no raw colour in added lines"
# fi

# Example: sensitive paths.
# for p in "${changed[@]}"; do
#   case "$p" in src/lib/*|next.config.ts|playwright.config.ts) high_paths+=("$p") ;; esac
# done
