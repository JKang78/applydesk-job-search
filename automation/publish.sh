#!/usr/bin/env bash
set -euo pipefail
branch=applydesk-feed
dir=$(mktemp -d)
trap 'git worktree remove --force "$dir" >/dev/null 2>&1 || true; rmdir "$dir" 2>/dev/null || true' EXIT
remote=$(git ls-remote --heads origin "refs/heads/$branch")
if [[ -n "$remote" ]]; then
  git fetch --quiet origin "refs/heads/$branch"
  git worktree add -q --detach "$dir" FETCH_HEAD
else
  git worktree add -q --detach "$dir" HEAD
  git -C "$dir" switch --orphan "$branch"
fi
node automation/scan.mjs "$dir/matches.json"
git -C "$dir" add -- matches.json matches.md
if ! git -C "$dir" diff --cached --quiet; then
  git -C "$dir" -c user.name=github-actions -c user.email=41898282+github-actions[bot]@users.noreply.github.com commit -qm "Update matching positions"
  git -C "$dir" push origin "HEAD:refs/heads/$branch"
fi
