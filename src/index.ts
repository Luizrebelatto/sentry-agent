import { createInterface } from "node:readline/promises";
import { runAgent } from "./agent/loop.js";
import { fix } from "./commands/fix.js";
import { openIssue } from "./commands/open-issue.js";
import { env } from "./config/env.js";
import { createGitHub } from "./github/client.js";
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
  if (!env.GITHUB_REPO) {
    console.log("Set GITHUB_REPO in .env to open a GitHub issue for this bug.");
    return;
  }
  const client = await connectGitHub();
  try {
    await openIssue(diagnosis, createGitHub(client, env.GITHUB_REPO));
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(renderError(error));
  process.exitCode = 1;
});
