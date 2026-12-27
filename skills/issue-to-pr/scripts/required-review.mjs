#!/usr/bin/env node
// Decide whether to open a draft from the PR checkout, keeping the approval count separate.
//
//   required-review.mjs <owner/repo> <branch> [--pr-base <branch>] [--base-sha <sha>] [--ready-only-reviewer <login>]... [--codex-action-reviewer <login>]
//
// Prints the approval rule, initial draft state, any after-create action and reasons. A failed read exits
// 2, so it never reads as "no review". It reads the branch's classic protection and rulesets through
// GraphQL, which answers for the caller: an account that can bypass a review rule reads 0 approvals.
// So when they read 0, it also reads the 10 newest PRs into the branch. GitHub sets a PR's
// reviewDecision only where a review is required, so a non-null one on any of them counts as one
// approval. When the GraphQL quota every agent on the account shares is spent, REST answers instead,
// with no reviewDecision. REST shows a classic rule's details only to admins, so there any protected
// branch counts as asking for one approval.

import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readyOnlyReviewers } from "../../pr-watch/scripts/ready-only-reviewers.mjs";

const RULES_QUERY = "query($o:String!,$n:String!,$q:String!){repository(owner:$o,name:$n){ref(qualifiedName:$q){refUpdateRule{requiredApprovingReviewCount} rules(first:100){nodes{type parameters{... on PullRequestParameters{requiredApprovingReviewCount}}}}}}}";

const PULLS_QUERY = "query($o:String!,$n:String!,$b:String!){repository(owner:$o,name:$n){pullRequests(baseRefName:$b,first:10,orderBy:{field:CREATED_AT,direction:DESC}){nodes{reviewDecision}}}}";

const gh = (args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const rateLimited = (error) => /rate limit|RATE_LIMITED/i.test(`${error?.stderr ?? ""}\n${error?.stdout ?? ""}`);
const highest = (counts) => Math.max(0, ...counts.filter(Number.isInteger));

function approvals(repo, branch) {
  const [owner, name] = repo.split("/");
  try {
    const { ref } = gh(["api", "graphql", "-f", `query=${RULES_QUERY}`, "-f", `o=${owner}`, "-f", `n=${name}`, "-f", `q=refs/heads/${branch}`]).data.repository;
    const rulesets = (ref?.rules?.nodes ?? []).filter((rule) => rule.type === "PULL_REQUEST");
    const count = highest([ref?.refUpdateRule?.requiredApprovingReviewCount, ...rulesets.map((rule) => rule.parameters?.requiredApprovingReviewCount)]);
    if (count) return count;
  } catch (error) {
    if (!rateLimited(error)) throw error;
    return restApprovals(repo, branch);
  }
  const { nodes } = gh(["api", "graphql", "-f", `query=${PULLS_QUERY}`, "-f", `o=${owner}`, "-f", `n=${name}`, "-f", `b=${branch}`]).data.repository.pullRequests;
  return nodes.some((pull) => pull.reviewDecision != null) ? 1 : 0;
}

function restApprovals(repo, branch) {
  process.stderr.write("required-review: GitHub's GraphQL quota is spent, so this reads REST, where any protected branch counts as asking for a review\n");
  const rulesets = restRulesets(repo, branch).filter((rule) => rule.type === "pull_request");
  const isProtected = gh(["api", `repos/${repo}/branches/${branch}`]).protected === true;
  return highest([isProtected ? 1 : 0, ...rulesets.map((rule) => rule.parameters?.required_approving_review_count)]);
}

function restRulesets(repo, branch) {
  try {
    return gh(["api", `repos/${repo}/rules/branches/${branch}?per_page=100`]);
  } catch (error) {
    // A plan without rulesets answers 403 or 404, and has none to read. A rate limit's 403 says
    // nothing about them.
    if (rateLimited(error) || !/HTTP 40[34]/.test(error?.stderr ?? "")) throw error;
    return [];
  }
}

function main(argv) {
  try {
    const { positionals, values } = parseArgs({
      args: argv, allowPositionals: true,
      options: {
        "ready-only-reviewer": { type: "string", multiple: true, default: [] },
        "codex-action-reviewer": { type: "string" },
        "pr-base": { type: "string" },
        "base-sha": { type: "string" },
      },
    });
    const [repo, branch] = positionals;
    if (positionals.length !== 2 || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      throw new Error("usage: required-review.mjs <owner/repo> <branch> [--pr-base <branch>] [--base-sha <sha>] [--ready-only-reviewer <login>]... [--codex-action-reviewer <login>]");
    }
    const count = approvals(repo, branch);
    const reviewers = readyOnlyReviewers({
      base: values["pr-base"] ?? branch, baseSha: values["base-sha"],
      codexActionReviewer: values["codex-action-reviewer"],
    });
    const transition = reviewers.find((bot) => bot.trigger === "ready_for_review");
    const openOnly = reviewers.find((bot) => bot.trigger === "opened");
    if (transition && openOnly) {
      throw new Error(`${transition.path} needs ready_for_review but ${openOnly.path} needs opened on a ready PR`);
    }
    for (const login of values["ready-only-reviewer"]) reviewers.push({ login, path: "pr-watch" });
    console.log(count ? `review required: ${count} approval${count === 1 ? "" : "s"}` : "no review required");
    console.log(`draft: ${transition || (count && !reviewers.length) ? "yes" : "no"}`);
    if (transition) console.log("after-create: gh pr ready <n>");
    for (const { login, path, trigger } of reviewers) {
      console.log(`reason: ${login} ${trigger === "ready_for_review" ? "needs ready_for_review" : "skips drafts"} (${path})`);
    }
    return 0;
  } catch (error) {
    console.error(`required-review: ${String(error?.stderr || error?.message).trim()}`);
    return 2;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
