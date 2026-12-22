import { createInterface } from "node:readline/promises";
import { runAgent } from "./agent/loop.js";
import type { History } from "./llm/openai.js";
import { renderAnswer, renderError } from "./ui/render.js";

async function main(): Promise<void> {
  const question = process.argv.slice(2).join(" ").trim();
  if (question) {
    console.log(renderAnswer((await runAgent([], question)).answer));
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
      const result = await runAgent(history, text);
      history = result.history;
      console.log(renderAnswer(result.answer));
    } catch (error) {
      console.error(renderError(error));
    }
    terminal.prompt();
  }
  terminal.close();
}

main().catch((error: unknown) => {
  console.error(renderError(error));
  process.exitCode = 1;
});
