// Run from the PR checkout root. Read the Actions fields used by publication
// and the gate without loading any action code from the checkout.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { matchesGlob } from "node:path";

const WORKFLOWS = ".github/workflows";
// The action produces output. A separate step chooses which account posts it.
const CODEX_ACTION = Symbol("Codex Action");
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
  if (/openai\/codex-action@/i.test(uses)) return CODEX_ACTION;
  const name = label.replaceAll("_", "-");
  if (!/\breview\b/i.test(name)) return;
  if (/\bclaude\b/i.test(name)) return "claude[bot]";
  if (/\bcodex\b/i.test(name)) return "chatgpt-codex-connector[bot]";
}

// Actions accepts both inline lists and block sequences. Include patterns
// are ordered: a later match can exclude or re-include a branch or file.
function patterns(value) {
  const text = value.trim();
  const items = text.startsWith("[") ? text.slice(1, -1).split(",") : text.split("\n");
  return items.map((item) => item.trim().replace(/^- +/, "").replace(/^(['"])(.*)\1$/, "$2"));
}

// Actions globs include dotfiles. Mask dots on both sides so Node treats
// them as ordinary characters. Git paths and refs cannot contain NUL.
function matches(value, pattern) {
  return matchesGlob(value.replaceAll(".", "\0"), pattern.replaceAll(".", "\0"));
}

function matchesFilter(filters, key, values) {
  const ignore = filters[key + "-ignore"];
  const list = patterns(ignore ?? filters[key]);
  return values.some((value) => {
    if (!value) throw new Error(`Cannot evaluate workflow ${key} without the PR base`);
    if (ignore) return !list.some((pattern) => matches(value, pattern));
    let included = false;
    for (const pattern of list) {
      const exclude = pattern.startsWith("!");
      if (matches(value, exclude ? pattern.slice(1) : pattern)) included = !exclude;
    }
    return included;
  });
}

function pullRequestFilters(on) {
  if (!/\bpull_request(?:_target)?\b/.test(on)) return;
  const events = fields(on);
  const pr = events.pull_request ?? events.pull_request_target ?? on;
  const filters = fields(pr);
  if (pr.trimStart().startsWith("{")) {
    for (const [, key, value] of pr.matchAll(/\b(types|branches|branches-ignore|paths|paths-ignore):\s*(\[[^\]]*\])/g)) {
      filters[key] = value;
    }
  }
  return filters;
}

function publicationTrigger(types) {
  // GitHub emits opened on creation, even when the PR is already ready.
  const opened = types === undefined || /\bopened\b/.test(types);
  const ready = /\bready_for_review\b/.test(types);
  if (opened) return ready ? "either" : "opened";
  if (ready) return "ready_for_review";
}

function workflowReviewers(path, context) {
  const yaml = readFileSync(path, "utf8").replaceAll("\r", "").replace(/#.*$/gm, "").replace(/^[ \t]*\n/gm, "");
  const { on, jobs, name } = fields(yaml);
  const filters = pullRequestFilters(on);
  if (!filters) return [];
  const trigger = publicationTrigger(filters.types);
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
      if (!guarded && !SKIPS_DRAFTS.test(condition)) continue;
      reviewers.push(login);
    }
  }
  if (!reviewers.length) return [];
  if ((filters.branches || filters["branches-ignore"]) && !matchesFilter(filters, "branches", [context.base])) return [];
  if ((filters.paths || filters["paths-ignore"]) && !matchesFilter(filters, "paths", context.changedFiles())) return [];
  return reviewers.map((bot) => {
    const login = bot === CODEX_ACTION ? context.codexActionReviewer : bot;
    if (!login) throw new Error(`${path}: set --codex-action-reviewer to the account that posts feedback`);
    return { login, path, trigger };
  });
}

export function readyOnlyReviewers({ base, baseSha, head = "HEAD", codexActionReviewer } = {}) {
  let files;
  try {
    files = readdirSync(WORKFLOWS, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  // GitHub evaluates PR paths on the three-dot diff. Read it once, only for
  // path-filtered workflows, and never treat a failed diff as an empty one.
  let changed;
  function changedFiles() {
    const range = `${baseSha ?? "origin/" + base}...${head}`;
    changed ??= execFileSync("git", ["diff", "--name-only", "-z", "--end-of-options", range, "--"], {
      encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    }).split("\0").filter(Boolean).slice(0, 300);
    return changed;
  }
  const context = { base, changedFiles, codexActionReviewer };
  return files.filter((file) => file.isFile() && /\.ya?ml$/i.test(file.name))
    .flatMap((file) => workflowReviewers(WORKFLOWS + "/" + file.name, context));
}
