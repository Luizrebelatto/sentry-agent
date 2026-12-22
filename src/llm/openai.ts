import OpenAI from "openai";
import { z } from "zod";
import { env } from "../config/env.js";
import { tools } from "../tools/index.js";

const client = new OpenAI({ apiKey: env.OPENAI_API_KEY });

export type History = OpenAI.Responses.ResponseInput;

export function callModel(instructions: string, input: History) {
  return client.responses.create({
    model: env.OPENAI_MODEL,
    instructions,
    input,
    tools: tools.map((tool) => ({
      type: "function" as const,
      name: tool.name,
      description: tool.description,
      parameters: z.toJSONSchema(tool.schema) as Record<string, unknown>,
      strict: true,
    })),
  });
}
