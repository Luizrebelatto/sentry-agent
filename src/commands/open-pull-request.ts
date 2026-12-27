import { randomBytes } from "node:crypto";
import type { Diagnosis } from "../diagnosis/schema.js";
import type { Proposal } from "../fix/propose.js";
import type { GitHub } from "../github/client.js";
import { draftPullRequest } from "../github/pull-request.js";
import { ask } from "../ui/ask.js";
import { renderAnswer, renderDiff } from "../ui/render.js";

// Returns the pull request URL, or null when the user does not approve it.
export async function openPullRequest(
  diagnosis: Diagnosis,
  issueUrl: string,
  proposal: Proposal,
  target: { base: string; isUpToDate: () => boolean },
  github: GitHub,
  askUser: (question: string) => Promise<string> = ask,
): Promise<string | null> {
  const user = await github.login();
  const draft = draftPullRequest(diagnosis, issueUrl, proposal);

  console.log(renderDiff(proposal.diff));
  console.log(renderAnswer(`## New pull request${draft.draft ? " (draft)" : ""}\n**${draft.title}**\n\n${draft.body}`));
  const answer = await askUser(`Open this pull request in ${github.repo} and assign it to ${user}? (y/N) `);
  if (!/^y(es)?$/i.test(answer)) {
    console.log(renderAnswer("Pull request not opened. Nothing was pushed."));
    return null;
  }
  if (!target.isUpToDate()) {
    throw new Error(`${target.base} has new commits since the fix was written. Run the command again.`);
  }

  const branch = `fix/${diagnosis.issueId.toLowerCase()}-${randomBytes(3).toString("hex")}`;
  await github.pushBranch(branch, target.base, draft.title, proposal.changes);

  let url: string;
  try {
    url = await github.createPullRequest({ ...draft, head: branch, base: target.base });
  } catch (error) {
    throw new Error(`The branch ${branch} was pushed, but the pull request failed. ${(error as Error).message}`);
  }
  console.log(renderAnswer(`## Pull request opened\n${url}`));

  try {
    await github.assign(url, user);
    console.log(renderAnswer(`Assigned to ${user}.`));
  } catch (error) {
    throw new Error(`The pull request is open, but it was not assigned to ${user}. ${(error as Error).message}`);
  }
  return url;
}
