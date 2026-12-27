import OpenAI from "openai";
import { env } from "../config/env.js";
import type { ToolDefinition } from "../tools/index.js";

const client = new OpenAI({ apiKey: env.OPENAI_API_KEY });

export type History = OpenAI.Responses.ResponseInput;

export function callModel(instructions: string, input: History, tools: ToolDefinition[]) {
  return client.responses.create({
    model: env.OPENAI_MODEL,
    instructions,
    input,
    tools: tools.map((tool) => ({
      type: "function" as const,
      ...tool,
      // Strict mode requires every parameter; Sentry's schemas have optional ones.
      strict: false,
    })),
  });
}
