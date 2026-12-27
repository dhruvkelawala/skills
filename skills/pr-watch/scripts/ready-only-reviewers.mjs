// Run from the PR checkout root. Recognize common Actions review jobs, keeping
// each draft condition with its own job so a separate CI job can't opt us in.
import { readdirSync, readFileSync } from "node:fs";

const WORKFLOWS = ".github/workflows";
const SKIPS_DRAFTS = /pull_request\.draft\s*(?:==\s*false|!=\s*true)\b|!\s*github\.event\.pull_request\.draft\b/i;

function reviewBot(job, workflowName) {
  const uses = job.match(/^ +(?:- +)?uses:.*$/gm)?.join("\n") ?? "";
  if (/anthropics\/claude-code-action@/i.test(uses)) return "claude[bot]";
  if (/openai\/codex-action@/i.test(uses)) return "chatgpt-codex-connector[bot]";

  const label = [workflowName, job.split(":")[0], job.match(/^ +name:.*$/m)?.[0]].join(" ").replaceAll("_", "-");
  if (!/\breview\b/i.test(label)) return;
  if (/\bclaude\b/i.test(label)) return "claude[bot]";
  if (/\bcodex\b/i.test(label)) return "chatgpt-codex-connector[bot]";
}

function workflowReviewers(path) {
  const yaml = readFileSync(path, "utf8").replaceAll("\r", "").replace(/#.*$/gm, "").replace(/^[ \t]*\n/gm, "");
  const triggers = yaml.match(/^['"]?on['"]?:.*(?:\n +.*)*/m)?.[0] ?? "";
  if (!/\bpull_request(?:_target)?\b/.test(triggers)) return [];
  // Including ready_for_review alongside opened does not exclude drafts.
  const onlyReady = /\btypes:\s*\[?\s*-?\s*['"]?ready_for_review\b/.test(triggers)
    && !/\b(opened|synchronize|reopened)\b/.test(triggers);
  const jobs = yaml.match(/^jobs: *\n( +)\S.*(?:\n +.*)*/m);
  if (!jobs) return [];
  const blocks = jobs[0].split(new RegExp(`^${jobs[1]}(?=[\\w-]+:)`, "m")).slice(1);
  const name = blocks.length === 1 ? [path, yaml.match(/^name:.*$/m)?.[0]].join(" ") : "";
  const reviewers = [];
  for (const job of blocks) {
    const conditions = job.match(/^ +(?:- +)?if: *(?:[>|]-? *\n +)?.*$/gm) ?? [];
    if (!onlyReady && !conditions.some((condition) => SKIPS_DRAFTS.test(condition))) continue;
    const login = reviewBot(job, name);
    if (login) reviewers.push({ login, path });
  }
  return reviewers;
}

export function readyOnlyReviewers() {
  let files;
  try {
    files = readdirSync(WORKFLOWS, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  return files.filter((file) => file.isFile() && /\.ya?ml$/i.test(file.name))
    .flatMap((file) => workflowReviewers(WORKFLOWS + "/" + file.name));
}
