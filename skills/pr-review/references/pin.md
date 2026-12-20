# Review checkout

Reached from [pin each PR](../SKILL.md#1-pin-each-pr).

A PR in another repository than the current checkout's needs a clone of it. Make one at `$HOME/.agent/pr-review/<repo>/clone` the first time, with `gh repo clone <owner>/<repo> <that path> -- --filter=blob:none`, and run this step's git commands there.

Then give each PR a read-only checkout of its head, for the reviewers and `try` to run from:

```bash
dir="$HOME/.agent/pr-review/<repo>/<n>"            # <repo> is the repository's name
git worktree add --detach "$dir" refs/pr-review/<n>-head 2>/dev/null \
  || git -C "$dir" checkout --detach refs/pr-review/<n>-head
```

Read the head side from that checkout and the base side with `git show`. Make no edits or commits there, and leave the user's own checkout on its branch. When the PR's head is already checked out in the current checkout, use that instead.
