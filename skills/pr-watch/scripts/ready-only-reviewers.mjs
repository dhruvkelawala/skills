// Run from the PR checkout root. Read the Actions fields used by publication
// and the gate without loading any action code from the checkout.
import { readdirSync, readFileSync } from "node:fs";

const WORKFLOWS = ".github/workflows";
const SKIPS_DRAFTS = /pull_request\.draft\s*(?:==\s*false|!=\s*true)\b|!\s*github\.event\.pull_request\.draft\b/i;

// Read one indentation level. Keep nested blocks intact so a folded if: owns
// every continuation line, and a step's if: never becomes the job's condition.
function fields(block = "") {
  const result = Object.create(null);
  const indent = block.match(/^ */)[0].length;
  let key;
  for (const line of block.split("\n")) {
    const field = line.slice(indent).match(/^['"]?([\w-]+)['"]?: *(.*)$/);
    if (field) {
      key = field[1];
      result[key] = field[2];
    } else if (key) {
      result[key] += (result[key] ? "\n" : "") + line;
    }
  }
  return result;
}

function steps(block = "") {
  const indent = block.match(/^( *)- /)?.[1];
  if (indent === undefined) return [];
  return block.split(new RegExp("^(?=" + indent + "- )", "m"))
    .map((step) => fields(step.replace(/^( *)- /, "$1  ")));
}

function reviewBot(uses = "", label = "") {
  if (/anthropics\/claude-code-action@/i.test(uses)) return "claude[bot]";
  if (/openai\/codex-action@/i.test(uses)) return "chatgpt-codex-connector[bot]";
  const name = label.replaceAll("_", "-");
  if (!/\breview\b/i.test(name)) return;
  if (/\bclaude\b/i.test(name)) return "claude[bot]";
  if (/\bcodex\b/i.test(name)) return "chatgpt-codex-connector[bot]";
}

function publicationTrigger(on) {
  if (!/\bpull_request(?:_target)?\b/.test(on)) return;
  const events = fields(on);
  const pr = events.pull_request ?? events.pull_request_target ?? on;
  const types = fields(pr).types ?? pr.match(/\btypes:\s*\[([^\]]*)\]/)?.[1];
  // GitHub emits opened on creation, even when the PR is already ready.
  const opened = types === undefined || /\bopened\b/.test(types);
  const ready = /\bready_for_review\b/.test(types);
  if (opened) return ready ? "either" : "opened";
  if (ready) return "ready_for_review";
}

function workflowReviewers(path) {
  const yaml = readFileSync(path, "utf8").replaceAll("\r", "").replace(/#.*$/gm, "").replace(/^[ \t]*\n/gm, "");
  const { on, jobs, name } = fields(yaml);
  const trigger = publicationTrigger(on);
  if (!trigger) return [];
  const entries = Object.entries(fields(jobs));
  const workflowName = entries.length === 1 ? [path, name].join(" ") : "";
  const reviewers = [];
  for (const [id, block] of entries) {
    const job = fields(block);
    const guarded = trigger === "ready_for_review" || SKIPS_DRAFTS.test(job.if);
    const actions = steps(job.steps)
      .map((step) => ({ login: reviewBot(step.uses), condition: step.if }))
      .filter(({ login }) => login);
    if (!actions.length) {
      const login = reviewBot(job.uses, [workflowName, id, job.name].join(" "));
      if (login) actions.push({ login });
    }
    for (const { login, condition } of actions) {
      if (guarded || SKIPS_DRAFTS.test(condition)) reviewers.push({ login, path, trigger });
    }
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
