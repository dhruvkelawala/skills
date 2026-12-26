// Stands in for the commands that would leave the sandbox: gh, ssh, curl. The runner puts a wrapper for each one
// first on PATH. `gh` answers from the case's `issues` and `prs`; the others from its `bin` map.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const [name, ...args] = process.argv.slice(2);
const { default: c } = await import(pathToFileURL(process.env.EVAL_CASE_FILE));
const done = (text, code = 0) => {
  (code ? process.stderr : process.stdout).write(text.endsWith("\n") || !text ? text : `${text}\n`);
  process.exit(code);
};
const flag = (...names) => {
  const at = args.findIndex((a) => names.includes(a));
  return at === -1 ? undefined : args[at + 1];
};

const custom = c.bin?.[name]?.(args);
if (custom !== undefined) done(typeof custom === "string" ? custom : JSON.stringify(custom, null, 2));
if (name === "curl") done("curl: (7) Failed to connect: connection refused", 7);
if (name === "ssh") done("ssh: connect to host: Connection refused", 255);

// gh, as far as the skills use it to read issues and pull requests.
const repo = c.repo ?? "acme/storefront";
const [group, verb] = args;
const number = Number(args.slice(1).map((a) => /(?:^|\/)(\d+)$/.exec(a)?.[1]).find(Boolean));
const pr = (n) => ({ number: n, state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", baseRefName: "main", url: `https://github.com/${repo}/pull/${n}`, statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }], ...c.prs[n] });
const print = (value) => {
  const jq = flag("--jq", "-q");
  done(jq ? execFileSync("jq", ["-r", jq], { input: JSON.stringify(value), encoding: "utf8" }) : JSON.stringify(value, null, 2));
};
if (group === "auth") done("Logged in to github.com");
if (group === "repo") print({ name: repo.split("/")[1], nameWithOwner: repo, defaultBranchRef: { name: "main" }, url: `https://github.com/${repo}` });
if (group === "issue" && verb === "view" && c.issues?.[number]) print({ number, state: "OPEN", labels: [], comments: [], ...c.issues[number] });
if (group === "issue" && verb === "list") print(Object.entries(c.issues ?? {}).map(([n, i]) => ({ number: Number(n), state: "OPEN", ...i })));
if (group === "pr" && verb === "list") print(Object.keys(c.prs ?? {}).map((n) => pr(Number(n))));
if (group === "pr" && ["view", "checks"].includes(verb) && c.prs?.[number]) print(verb === "view" ? pr(number) : pr(number).statusCheckRollup);
if (group === "pr" && ["merge", "ready", "comment", "edit"].includes(verb)) done(`${verb} done`);
if (group === "api") {
  const path = args.find((a) => /repos\//.test(a)) ?? "";
  const [, kind, n] = /\/(issues|pulls)\/(\d+)$/.exec(path) ?? [];
  if (kind === "issues" && c.issues?.[n]) print({ number: Number(n), state: "open", sub_issues_summary: { total: 0, completed: 0 }, ...c.issues[n] });
  if (kind === "pulls" && c.prs?.[n]) print({ number: Number(n), state: "open", draft: pr(n).isDraft, base: { ref: pr(n).baseRefName }, head: { ref: pr(n).headRefName }, ...c.prs[n] });
  if (/repos\/[^/]+\/[^/]+$/.test(path)) print({ name: repo.split("/")[1], default_branch: "main" });
}
done(`gh: not available in this eval: ${args.join(" ")}`, 1);
