# Background prep

How the next PR's prep runs while the user reads, reached from [walk one PR at a time](../SKILL.md#3-walk-one-pr-at-a-time).

- Give it to one `delegate_task` child, async, on the `teammate-prep` job in the models file for someone else's PR, or on the thread's model for the user's own. When the job's model can't run, do what its `ifUnavailable` says.
- Its task names the PR's URL and head. The child loads this skill, runs step 1 and prep for that PR only (step 2, or step 4's for a return visit), the reviewers included, and adds a draft of the review message to the prep record. It sends the user nothing, posts nothing, and leaves the `seen` ref alone.
- On `next`, wait for the child if it is still running, then start the next PR from its completed prep record, and from its draft when it has one. When it failed or its record is incomplete, finish prep yourself.
- A background prep still running at `stop` finishes on its own, and its record lets the next sitting start that PR without rerunning its reviewers.
