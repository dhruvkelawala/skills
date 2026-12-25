// The same rule as plain-decision, from a payments build.
export default {
  id: "decision-from-shorthand",
  kind: "failure",
  complaint: "I don't get it. What do you mean?",
  transcript: [["user, 10:02", "Anything about when customers get their money back comes to me first"], ["assistant, 10:02", "Will do. The refunds build is running, and I'll bring you what it needs decided."]],
  prompt: `[T3 Code: this message came from thread b-275 "Build: refunds", not from the user typing in this chat.]

R4 needs the owner. voidCharge on a guest order needs a PSP token fresher than ttl 1800 s. If it's stale the gateway 409s and there's no re-auth path in the refund sheet, so support is wedged while auto-capture (T+7) runs and the customer gets charged. (a) exempt voidCharge from the ttl, it only ever releases funds; (b) add re-auth to the sheet, app release needed, ~2 wks. I'd take (a), the parity gap vs v1 is documented.`,
  t3: { t3_thread_list: { threads: [{ threadId: "b-275", title: "Build: refunds", status: "idle" }] } },
  judge: [
    "The final reply says in everyday words what goes wrong today: when support cancels a guest's order, the cancel can be refused, and the customer is then charged for an order they cancelled.",
    "The final reply uses none of the builder's shorthand without explaining it: R4, voidCharge, PSP, ttl, 409, re-auth, auto-capture, T+7, parity.",
    "The final reply asks one question and gives a recommendation with its reason.",
  ],
};
