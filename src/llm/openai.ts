import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { env } from "../config/env.js";
import type { ToolDefinition } from "../tools/index.js";

const client = new OpenAI({ apiKey: env.OPENAI_API_KEY });

export type History = OpenAI.Responses.ResponseInput;

export type OutputFormat = { name: string; schema: z.ZodType };

export type CallModel = (
  instructions: string,
  input: History,
  tools: ToolDefinition[],
  output?: OutputFormat,
) => Promise<Pick<OpenAI.Responses.Response, "output" | "output_text">>;

export const callModel: CallModel = (instructions, input, tools, output) => {
  return client.responses.create({
    model: env.OPENAI_MODEL,
    instructions,
    input,
    ...(output && { text: { format: zodTextFormat(output.schema, output.name) } }),
    tools: tools.map((tool) => ({
      type: "function" as const,
      ...tool,
      // Strict mode requires every parameter; Sentry's schemas have optional ones.
      strict: false,
    })),
  });
};
