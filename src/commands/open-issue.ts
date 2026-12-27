import type { Diagnosis } from "../diagnosis/schema.js";
import type { GitHub } from "../github/client.js";
import { draftIssue, issuePrefix } from "../github/issue.js";
import { ask } from "../ui/ask.js";
import { renderAnswer } from "../ui/render.js";

// Returns the issue URL, or null when the user does not approve it.
export async function openIssue(
  diagnosis: Diagnosis,
  github: GitHub,
  askUser: (question: string) => Promise<string> = ask,
): Promise<string | null> {
  console.error("Logging in to GitHub. Approve the access in your browser.");
  const user = await github.login();

  const existing = await github.findOpenIssue(issuePrefix(diagnosis.issueId));
  if (existing) {
    console.log(renderAnswer(`## Issue already open\n${existing}`));
    return existing;
  }

  const draft = draftIssue(diagnosis);
  console.log(renderAnswer(`## New GitHub issue\n**${draft.title}**\n\n${draft.body}`));
  const answer = await askUser(`Create this issue in ${github.repo} as ${user}? (y/N) `);
  if (!/^y(es)?$/i.test(answer)) {
    console.log(renderAnswer("Issue not created."));
    return null;
  }

  const url = await github.createIssue(draft);
  console.log(renderAnswer(`## Issue created\n${url}`));
  return url;
}
