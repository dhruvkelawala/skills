# Chat tour

The tour to write in chat when a PR has no guide, reached from [walk one PR at a time](../SKILL.md#3-walk-one-pr-at-a-time).

The whole route, in the order to read it: design changes first, most important first, then the rest of the route. A **design change** changes how the parts of the system fit together or what the system promises. Look for these, roughly in this order of importance:

- **Authority:** who may do what, as which identity, and where that is checked.
- **Data:** new or changed tables, columns, keys, indexes and migrations, and what is kept for how long.
- **Ownership:** which component now owns a piece of state, a process or a decision, and what moved.
- **Contracts:** APIs, events, protocols, message shapes, config keys and flags that other parts or other teams rely on.
- **Flow and timing:** new processes, queues, schedulers or loops, and their ordering, idempotency, retries and concurrency.
- **Failure:** what happens when a dependency is down or a step half-completes, and how it recovers.
- **Dependencies:** new external services or packages, and which way modules now depend on each other.
- **Rollout:** production switches, defaults, and changes that cannot be undone.

Each stop is one numbered item: the file and lines, the name the lines define (a function, a test, or a constant), then what to look at there and why, in one or two sentences. For a design change, state the decision as one claim and say what it constrains, couples or makes hard to undo. Every file a reviewer flagged is a stop that names the finding, its priority and its reviewer, at any priority. Point at the lines instead of quoting them. Count the files that carry no design, such as lockfiles and snapshots, in one closing line. When a PR has no design change, say so in one line and start the route at the first flagged file.

````md
1. `src/runtime/reminders/fire.ts:351-372`, `fireReminder`: **a reminder fires as the person who set it.** The tick claims a Slack event as the requester and rechecks membership, `slack:reply` and the channel audience on every attempt, so a reminder carries its requester's authority days after it was set.
2. `src/runtime/reminders/store.ts:88`, `claimReminder`: the claim is one `UPDATE` guarded by `claimed_at IS NULL`. **P1, second opinion:** the row is read before the update, so two ticks can claim the same reminder.
3. `test/runtime/reminders/fire.test.ts:40-61`, "a reminder fires as its requester": the only test of the tick. **P2, Spec:** it runs one tick at a time, so it passes with the double claim above.
````
