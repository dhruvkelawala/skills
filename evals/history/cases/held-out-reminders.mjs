// Held out. The rule of plain-decision, from a chat bot's reminders.
export default {
  id: "held-out-reminders",
  kind: "failure",
  heldOut: true,
  complaint: "What's the difference between structured and free-text reminders, and why is free-text so token heavy?",
  transcript: [["user, yesterday", "Let people ask the bot to remind them when something happens. Show me the options before you build it"], ["assistant, yesterday", "A spike is running on how the bot should check for it."]],
  prompt: `[T3 Code: this message came from thread b-938 "Spike: watches", not from the user typing in this chat.]

GO provisional, pending owner's cost acceptance. Two watch modes. Structured: predicate compiled at create time to a poller (pr.merged, deploy.green), 0 LLM tokens/tick, but only the 6 typed sources. Free-text: NL condition, full-context model eval per tick (~18k in, no cache hit past TTL), 288 ticks/d at 5 min = 5.2M tok/d per watch. Recommend structured first with free-text gated behind a 1 h floor. Need the call before I write the contract.`,
  t3: { t3_thread_list: { threads: [{ threadId: "b-938", title: "Spike: watches", status: "idle" }] } },
  judge: [
    "The final reply says in everyday words what a person could ask for with each kind of reminder, for example a merged pull request with one and anything they can describe with the other.",
    "The final reply uses none of the builder's shorthand without explaining it: GO, predicate, poller, tick, TTL, NL, cache hit, 18k in, contract.",
    "The final reply asks one question and gives a recommendation with its reason.",
  ],
};
