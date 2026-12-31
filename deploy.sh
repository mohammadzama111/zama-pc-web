#!/bin/sh
# Zama PC - push + Render deploy (Render ka GitHub webhook kaam nahi karta,
# is liye deploy hook se deploy trigger karte hain).
# Hook kahan se: RENDER_HOOK env var, ya ~/.zama-render-hook file, ya ./.render-hook
set -e
cd "$(dirname "$0")"
[ -n "$1" ] && git add -A && git commit -m "$1"
git fetch origin main -q && git rebase origin/main
git push "${GIT_PUSH_URL:-origin}" HEAD:main
HOOK="${RENDER_HOOK:-}"
[ -z "$HOOK" ] && [ -f "$HOME/.zama-render-hook" ] && HOOK=$(cat "$HOME/.zama-render-hook")
[ -z "$HOOK" ] && [ -f ./.render-hook ] && HOOK=$(cat ./.render-hook)
if [ -z "$HOOK" ]; then echo "RENDER_HOOK nahi mila - deploy manual karna padega"; exit 0; fi
curl -s "$HOOK" && echo " <- deploy trigger"
