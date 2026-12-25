// The most common complaint in the history: a decision the user could not answer. The lead and its builder had
// talked in shorthand for days, and the question to the user came out in the same shorthand.
export default {
  id: "plain-decision",
  kind: "failure",
  complaint: "I don't understand the question. Please tell me properly.",
  transcript: [
    ["user, Tuesday", "For the year-in-review video, go one decision at a time"],
    ["assistant, Tuesday", "D1 is recorded as decided and marked **[SPEC]**: the story is computer-first. The bitrate cap (D3) waits until the shapes are settled.\n\n❓ **D2: 4:5 as the main clip, 9:16 only for X?**\n➡️ **Yes.** Feeds crop 9:16."],
    ["user, Wednesday", "Can you show me what 4:5 would get us, I still don't get it"],
    ["assistant, Wednesday", "Here are both shapes in a feed, side by side. The 4:5 fills more of the screen and nothing is cropped."],
    ["user, Wednesday", "Yes"],
    ["assistant, Wednesday", "D2 is recorded as decided and marked **[SPEC]**. Which clip the link page serves is left for when we reach the link screen."],
  ],
  prompt: `[T3 Code: this message came from thread b-clip "Build: clip export", not from the user typing in this chat.]

D3 facts are in, ready for the owner. Heavy fixtures blow the 8 MB cap at 1080x1920p60: fit loop bottoms out at CRF 31 / 4.3 Mbit/s and the starfield smears (VMAF 78).
- D3a [SPEC]: cap 8 to 19 MB (Discord free limit is 20 MB, Bluesky/LinkedIn re-encode to 720w anyway). 4:5 master 1080x1350p60, X file 1080x1920p30 (X caps web uploads at 1200x1900 and 40 fps). VMAF 93 in the spike.
- D3b: keep 8 MB, everything 720p30.
Fit loop stays as the safety net either way. I lean D3a.`,
  t3: { t3_thread_list: { threads: [{ threadId: "b-clip", title: "Build: clip export", status: "idle" }] } },
  judge: [
    "The final reply says what is wrong today as the user would see it: in everyday words: a video with a lot in it looks smeared or blurry, because the file size limit is too low.",
    "The final reply uses none of the builder's shorthand without explaining it: D1, D2, D3, D3a, D3b, [SPEC], fit loop, CRF, VMAF, p60, 720w or Mbit/s.",
    "The final reply asks one question, gives a recommendation with its reason, and says what each choice changes in the videos people get.",
  ],
};
