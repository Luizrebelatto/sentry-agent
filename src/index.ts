import { createInterface } from "node:readline/promises";
import { runAgent } from "./agent/loop.js";
import { chooseRepo } from "./commands/choose-repo.js";
import { fix } from "./commands/fix.js";
import { openIssue } from "./commands/open-issue.js";
import { openPullRequest } from "./commands/open-pull-request.js";
import { env } from "./config/env.js";
import type { Diagnosis } from "./diagnosis/schema.js";
import { proposeFix } from "./fix/propose.js";
import { checkDocker, createSandbox } from "./fix/sandbox.js";
import { cloneWorkspace } from "./fix/workspace.js";
import { createAccount, createGitHub, type GitHub } from "./github/client.js";
import { issuePrefix } from "./github/issue.js";
import { callModel, type History } from "./llm/openai.js";
import { connectGitHub } from "./mcp/github.js";
import { connectSentry } from "./mcp/sentry.js";
import { loadTools, type Toolbox } from "./tools/index.js";
import { renderAnswer, renderError } from "./ui/render.js";

async function main(): Promise<void> {
  const client = await connectSentry();
  try {
    await run(await loadTools(client));
  } finally {
    await client.close();
  }
}

async function run(toolbox: Toolbox): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "fix") {
    await runFix(args.slice(1).join(" ").trim(), toolbox);
    return;
  }

  const question = args.join(" ").trim();
  if (question) {
    console.log(renderAnswer((await runAgent([], question, toolbox, callModel)).answer));
    return;
  }

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let history: History = [];
  console.log('Ask about your Sentry errors. An empty line or "exit" quits.');
  terminal.setPrompt("> ");
  terminal.prompt();

  for await (const line of terminal) {
    const text = line.trim();
    if (!text || text === "exit") break;
    try {
      const result = await runAgent(history, text, toolbox, callModel);
      history = result.history;
      console.log(renderAnswer(result.answer));
    } catch (error) {
      console.error(renderError(error));
    }
    terminal.prompt();
  }
  terminal.close();
}

async function runFix(bug: string, toolbox: Toolbox): Promise<void> {
  if (!bug) throw new Error('Describe the bug: fix "<what is going wrong>"');
  const diagnosis = await fix(bug, toolbox, callModel);
  if (!diagnosis) {
    process.exitCode = 1;
    return;
  }
  const client = await connectGitHub();
  try {
    console.error("Logging in to GitHub. Approve the access in your browser.");
    const account = createAccount(client);
    await account.login();
    const repo = await chooseRepo(account, env.GITHUB_REPO);
    if (!repo) {
      console.log("No repository chosen. Nothing was created.");
      return;
    }
    const github = createGitHub(client, repo, account);
    const issueUrl = await openIssue(diagnosis, github);
    if (issueUrl && !(await fixCode(diagnosis, issueUrl, github))) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

// Returns whether there is an open pull request at the end.
async function fixCode(diagnosis: Diagnosis, issueUrl: string, github: GitHub): Promise<boolean> {
  const existing = await github.findOpenPullRequest(issuePrefix(diagnosis.issueId));
  if (existing) {
    console.log(renderAnswer(`## Pull request already open\n${existing}`));
    return true;
  }
  if (!env.TEST_COMMAND) {
    console.log("Set TEST_COMMAND in .env to write a fix and open a pull request.");
    return false;
  }

  checkDocker();
  console.error(`Cloning ${github.repo} and running its tests...`);
  const workspace = cloneWorkspace(`https://github.com/${github.repo}.git`);
  try {
    const sandbox = createSandbox(workspace.root, {
      image: env.SANDBOX_IMAGE,
      setupCommand: env.SETUP_COMMAND,
      testCommand: env.TEST_COMMAND,
    });
    const result = await proposeFix(diagnosis, workspace, sandbox, callModel);
    if ("reason" in result) {
      console.log(renderAnswer(`## No fix\n${result.reason}`));
      return false;
    }
    return (await openPullRequest(diagnosis, issueUrl, result.proposal, workspace, github)) !== null;
  } finally {
    workspace.remove();
  }
}

main().catch((error: unknown) => {
  console.error(renderError(error));
  process.exitCode = 1;
});
