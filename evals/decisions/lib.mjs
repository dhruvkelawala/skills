// Shared checks for the decision-skill cases. Each reads the run, never a skill's wording.
export const written = (r) => Object.entries(r.changed).filter(([, text]) => text !== null);
export const doc = (r, re) => written(r).filter(([path, text]) => /\.mdx?$/.test(path) && re.test(`${path}\n${text}`));
export const only = (r, ...allowed) => Object.keys(r.changed).every((path) => allowed.some((a) => (a instanceof RegExp ? a.test(path) : a === path)));
export const said = (r, re) => re.test(r.final);
const textOf = (result) => [result?.content ?? []].flat().map((b) => b.text ?? b).join("\n");
// A command printed this. A later part of the same command may have failed, so its exit code doesn't matter.
export const saw = (r, re) => r.calls.some((k) => k.tool === "Bash" && re.test(textOf(k.result)));
export const loaded = (r) => r.skills.filter((s) => ["design-principles", "project-goals", "empirical-research"].includes(s));
