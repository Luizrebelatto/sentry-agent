import type { Diagnosis } from "../diagnosis/schema.js";
import type { Proposal } from "../fix/propose.js";
import { issuePrefix, publicText } from "./issue.js";

export function draftPullRequest(diagnosis: Diagnosis, issueUrl: string, proposal: Proposal) {
  const tests = proposal.reproduced
    ? "The new tests fail without the fix and pass with it."
    : "All tests pass, but **no test reproduces the bug**. Check the fix by hand before merging.";
  const body = [
    "## Cause",
    proposal.cause,
    "",
    "## Fix",
    proposal.change,
    "",
    "## Tests",
    tests,
    "",
    `Sentry: ${diagnosis.issueUrl}`,
    `Closes #${issueUrl.split("/").pop()}`,
    "",
    "Written by an AI agent. Review it before merging.",
  ].join("\n");

  return {
    title: issuePrefix(diagnosis.issueId) + publicText(diagnosis.title).replace(/\s+/g, " ").slice(0, 200),
    body: publicText(body),
    draft: !proposal.reproduced,
  };
}
